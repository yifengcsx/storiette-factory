// 阅读器冒烟：真实构建产物 + 临时 userData，经 CDP 断言排版、拼音、夜间与偏好恢复。
//
// 步骤：
// 1. 启动构建产物一次，让 main 建库（迁移）；
// 2. 用 Node 侧 better-sqlite3（N-API）直接插入 1 篇故事 + 2 张程序生成的 PNG；
// 3. 再次启动，打开阅读器断言 24px/2.0/560px、ruby、字号/夜间/拼音、打印默认值、
//    返回再进偏好恢复、880×600 布局，最后删库验证中文错误态。
//
// 用法：npm run build && node scripts/reader-smoke/run.mjs [--keep]
// 依赖 Node 22+ 的全局 fetch/WebSocket、better-sqlite3 与本地 Electron 二进制。

import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import Database from 'better-sqlite3'
import electronPath from 'electron'

const ROOT = path.resolve(import.meta.dirname, '../..')
const KEEP = process.argv.includes('--keep')

const STORY_ID = 'story-reader-smoke'
const TITLE = '屋顶上的灯笼'
const WORD_COUNT = 80
const PARAGRAPHS = [
  '雪停了，森林里静得能听见月光落在树枝上的声音。',
  '小狐狸阿橙围着红围巾，在门口捡到一盏暖黄的小灯笼。',
  '“屋顶？”阿橙抬头，只看见黑黑的树影。',
  '月亮升起来，灯笼的光沿着屋顶，照到一条回家的小路上。',
]
const IMAGE_WIDTH = 320
const IMAGE_HEIGHT = 240

const failures = []
const facts = {}

function check(condition, message) {
  if (!condition) {
    failures.push(message)
  }
}

function near(actual, expected, tolerance = 0.6) {
  return typeof actual === 'number' && Math.abs(actual - expected) <= tolerance
}

function log(message) {
  console.log(`[reader-smoke] ${message}`)
}

async function freePort() {
  const server = net.createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => server.close(resolve))
  return port
}

function startElectron(args, userDataDir) {
  const child = spawn(electronPath, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      STORIETTE_E2E: '1',
      STORIETTE_USER_DATA_DIR: userDataDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const collect = (chunk) => {
    output += String(chunk)
    if (output.length > 20000) {
      output = output.slice(-20000)
    }
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  return { child, output: () => output }
}

function waitForExit(started, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      started.child.kill('SIGKILL')
    }, timeoutMs)
    started.child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, output: started.output() })
    })
  })
}

async function fetchPageTarget(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`)
  const targets = await response.json()
  return targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
}

async function waitFor(condition, timeoutMs, label, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await condition()
      if (value) {
        return value
      }
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(
    `等待超时：${label}${lastError === null ? '' : `（最后错误：${lastError.message}）`}`,
  )
}

function connectCdp(webSocketUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(webSocketUrl)
    const pending = new Map()
    let nextId = 1

    const send = (method, params = {}) =>
      new Promise((resolveCall, rejectCall) => {
        const id = nextId
        nextId += 1
        pending.set(id, { resolve: resolveCall, reject: rejectCall })
        socket.send(JSON.stringify({ id, method, params }))
      })

    socket.addEventListener('open', () => resolve({ send, close: () => socket.close() }))
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')))
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const call = pending.get(message.id)
      if (call === undefined) {
        return
      }
      pending.delete(message.id)
      if (message.error !== undefined) {
        call.reject(new Error(message.error.message))
      } else {
        call.resolve(message.result)
      }
    })
  })
}

async function evaluate(cdp, expression) {
  const response = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (response.exceptionDetails !== undefined) {
    throw new Error(`页面求值异常：${response.exceptionDetails.text ?? 'unknown'}`)
  }
  return response.result.value
}

async function launchApp(userDataDir, label) {
  const port = await freePort()
  log(`启动构建产物（${label}）：userData=${userDataDir} CDP=${port}`)
  const started = startElectron(['.', `--remote-debugging-port=${port}`], userDataDir)
  const target = await waitFor(() => fetchPageTarget(port), 30000, '页面调试目标')
  const cdp = await connectCdp(target.webSocketDebuggerUrl)
  await cdp.send('Runtime.enable')
  await waitFor(
    () => evaluate(cdp, `typeof window.storiette === 'object'`),
    20000,
    'window.storiette 注入',
  )
  return { started, cdp }
}

async function shutdownApp(app) {
  app.cdp.close()
  app.started.child.kill('SIGTERM')
  return waitForExit(app.started, 15000)
}

function waitForTestId(cdp, testId, label, timeoutMs = 15000) {
  return waitFor(
    () => evaluate(cdp, `Boolean(document.querySelector('[data-testid="${testId}"]'))`),
    timeoutMs,
    label,
  )
}

async function clickTestId(cdp, testId) {
  return evaluate(
    cdp,
    `(() => {
      const node = document.querySelector('[data-testid="${testId}"]')
      if (node === null) return false
      node.click()
      return true
    })()`,
  )
}

async function fetchReaderSettings(cdp) {
  return evaluate(
    cdp,
    `(async () => {
      const result = await window.storiette.getSettings()
      return result.ok ? result.data.reader : null
    })()`,
  )
}

// ---------------------------------------------------------------------------
// 程序生成 4:3 纯色 PNG（不新增依赖）
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

function makePng(width, height, [red, green, blue]) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = red
    row[2 + x * 3] = green
    row[3 + x * 3] = blue
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------
// 种子数据
// ---------------------------------------------------------------------------

async function seedStory(userDataDir) {
  const illustrationsRoot = path.join(userDataDir, 'illustrations', STORY_ID)
  await mkdir(illustrationsRoot, { recursive: true })
  await writeFile(
    path.join(illustrationsRoot, '0.png'),
    makePng(IMAGE_WIDTH, IMAGE_HEIGHT, [214, 196, 168]),
  )
  await writeFile(
    path.join(illustrationsRoot, '1.png'),
    makePng(IMAGE_WIDTH, IMAGE_HEIGHT, [111, 127, 79]),
  )

  const dbPath = path.join(userDataDir, 'library.db')
  const db = new Database(dbPath)
  try {
    db.pragma('busy_timeout = 3000')
    db.prepare(
      `INSERT INTO stories (
        id, created_at, age_band, mode, inspiration, seed_json, title, one_liner,
        paragraphs_json, visual_anchor, main_tag, sub_tags_json, ending_form, word_count,
        text_model, image_model, prompt_version, self_check_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      STORY_ID,
      '2026-12-03T00:00:00.000Z',
      '6-7',
      'inspiration',
      '一盏灯笼',
      null,
      TITLE,
      '小狐狸把灯笼送到屋顶。',
      JSON.stringify(PARAGRAPHS),
      '雪夜森林里的一盏暖黄灯笼',
      '勇气',
      JSON.stringify(['亲情', '成长']),
      '回环',
      WORD_COUNT,
      'smoke-text-model',
      'wan2.7-image',
      'smoke-prompt-v1',
      JSON.stringify({
        scores: { ageFit: 5, aftertaste: 4, childlikeLanguage: 5, structure: 4 },
        weakest: 'aftertaste',
        resemblance: '无',
        adaptationNote: '冒烟样例',
      }),
    )
    db.prepare(
      `INSERT INTO story_illustrations (
        story_id, scene_index, after_paragraph, description, file_name
      ) VALUES (?, ?, ?, ?, ?)`,
    ).run(STORY_ID, 0, 1, '雪地里的灯笼', '0.png')
    db.prepare(
      `INSERT INTO story_illustrations (
        story_id, scene_index, after_paragraph, description, file_name
      ) VALUES (?, ?, ?, ?, ?)`,
    ).run(STORY_ID, 1, 3, '屋顶上的小兔子', '1.png')
  } finally {
    db.close()
  }
  log(`已插入故事与两张插图：${path.join(userDataDir, 'library.db')}`)
}

async function deleteStory(userDataDir) {
  const db = new Database(path.join(userDataDir, 'library.db'))
  try {
    db.pragma('busy_timeout = 3000')
    db.prepare('DELETE FROM story_illustrations WHERE story_id = ?').run(STORY_ID)
    db.prepare('DELETE FROM stories WHERE id = ?').run(STORY_ID)
  } finally {
    db.close()
  }
  log('已删除故事行，用于验证阅读器中文错误态')
}

// ---------------------------------------------------------------------------
// 断言表达式
// ---------------------------------------------------------------------------

const READER_METRICS_EXPRESSION = `(() => {
  const root = document.querySelector('[data-testid="reader-view"]')
  if (root === null) return null
  const story = root.querySelector('.reader-story')
  const paragraph = root.querySelector('.reader-paragraph')
  const title = root.querySelector('.reader-title')
  const meta = root.querySelector('.reader-meta')
  const figure = root.querySelector('.reader-figure')
  const image = figure === null ? null : figure.querySelector('img')
  const rt = root.querySelector('.reader-story rt')
  const style = (node) => (node === null ? null : getComputedStyle(node))
  const px = (value) => (value === null || value === undefined ? null : Number.parseFloat(value))
  const storyRect = story === null ? null : story.getBoundingClientRect()
  const figureRect = figure === null ? null : figure.getBoundingClientRect()
  const imageRect = image === null ? null : image.getBoundingClientRect()
  return {
    paragraphCount: root.querySelectorAll('.reader-paragraph').length,
    paragraphFontSize: px(style(paragraph)?.fontSize ?? null),
    paragraphLineHeight: px(style(paragraph)?.lineHeight ?? null),
    paragraphTextAlign: paragraph === null ? null : style(paragraph).textAlign,
    paragraphTextIndent: px(style(paragraph)?.textIndent ?? null),
    paragraphLineBreak: paragraph === null ? null : style(paragraph).lineBreak,
    storyWidth: storyRect === null ? null : storyRect.width,
    storyMaxWidth: story === null ? null : style(story).maxWidth,
    titleFontSize: px(style(title)?.fontSize ?? null),
    metaFontSize: px(style(meta)?.fontSize ?? null),
    metaText: meta === null ? null : meta.textContent,
    wordCount: root.querySelectorAll('.reader-story .word').length,
    rubyCount: root.querySelectorAll('.reader-story ruby').length,
    rtCount: root.querySelectorAll('.reader-story rt').length,
    rtDisplay: rt === null ? null : style(rt).display,
    rtFontSize: px(style(rt)?.fontSize ?? null),
    rtPaddingLeft: px(style(rt)?.paddingLeft ?? null),
    rtVisibility: rt === null ? null : style(rt).visibility,
    figureCount: root.querySelectorAll('.reader-figure').length,
    figureWidth: figureRect === null ? null : figureRect.width,
    figureMarginTop: px(style(figure)?.marginTop ?? null),
    imageHeight: imageRect === null ? null : imageRect.height,
    imageRadius: image === null ? null : style(image).borderRadius,
    imageBorderWidth: image === null ? null : style(image).borderTopWidth,
    imageShadow: image === null ? null : style(image).boxShadow,
    imageFilter: image === null ? null : style(image).filter,
    imageReady: image !== null && image.complete && image.naturalWidth === ${IMAGE_WIDTH},
    captionCount: root.querySelectorAll('figcaption').length,
    childKinds: story === null ? [] : [...story.children].map((node) => node.tagName.toLowerCase()),
    rootBackground: style(root).backgroundColor,
    paragraphColor: style(paragraph)?.color ?? null,
    nightClass: root.classList.contains('reader--night'),
    pinyinPressed: root.querySelector('[data-testid="reader-pinyin"]')?.getAttribute('aria-pressed'),
    sizePressed: ['s', 'm', 'l']
      .map((size) => root.querySelector('[data-testid="reader-size-' + size + '"]')?.getAttribute('aria-pressed'))
      .join(','),
    nightPressed: root.querySelector('[data-testid="reader-night"]')?.getAttribute('aria-pressed'),
    scrollHeight: document.documentElement.scrollHeight,
    storyHeight: storyRect === null ? null : storyRect.height,
    scrollY: window.scrollY,
    text: root.innerText,
    stackLeak: /node_modules|\\n\\s+at\\s|Error:/.test(root.innerText),
    absolutePathLeak: /\\/Users\\/|\\/tmp\\/|\\\\Users\\\\/.test(root.innerText),
  }
})()`

const LAYOUT_880_EXPRESSION = `(() => {
  const toolbar = document.querySelector('.reader-toolbar')
  const story = document.querySelector('.reader-story')
  const paragraph = document.querySelector('.reader-paragraph')
  const toolbarRect = toolbar === null ? null : toolbar.getBoundingClientRect()
  const storyRect = story === null ? null : story.getBoundingClientRect()
  const buttons = [...document.querySelectorAll('.reader-toolbar .reader-tool')].map((node) => {
    const rect = node.getBoundingClientRect()
    return { label: node.getAttribute('aria-label'), left: rect.left, right: rect.right, top: rect.top }
  })
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    toolbarFlexWrap: toolbar === null ? null : getComputedStyle(toolbar).flexWrap,
    toolbarHeight: toolbarRect === null ? null : toolbarRect.height,
    toolbarInViewport:
      toolbarRect !== null && toolbarRect.left >= 0 && toolbarRect.right <= window.innerWidth + 1,
    buttonsInViewport: buttons.every((button) => button.left >= 0 && button.right <= window.innerWidth + 1),
    storyWidth: storyRect === null ? null : storyRect.width,
    paragraphFontSize:
      paragraph === null ? null : Number.parseFloat(getComputedStyle(paragraph).fontSize),
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }
})()`

const ERROR_EXPRESSION = `(() => {
  const error = document.querySelector('[data-testid="reader-error"]')
  return {
    hasError: error !== null,
    text: error === null ? null : error.innerText,
    hasBack: document.querySelector('[data-testid="reader-error-back"]') !== null,
    hasReaderBody: document.querySelector('.reader-paragraph') !== null,
    stackLeak: error === null ? false : /node_modules|\\n\\s+at\\s|Error:/.test(error.innerText),
    absolutePathLeak: error === null ? false : /\\/Users\\/|\\/tmp\\//.test(error.innerText),
  }
})()`

// ---------------------------------------------------------------------------
// 冒烟流程
// ---------------------------------------------------------------------------

async function probeReader() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-reader-smoke-'))
  let app = null
  let phase2 = null
  try {
    // 1. 先启动一次，让 main 建库。
    app = await launchApp(userDataDir, '建库')
    await waitForTestId(app.cdp, 'library-view', '首次启动书架', 20000)
    await waitForTestId(app.cdp, 'empty-library', '首次启动空库', 20000)
    facts.firstExit = await shutdownApp(app)
    app = null

    // 2. 直接写库 + 插图。
    await seedStory(userDataDir)

    // 3. 再次启动并进入阅读器。
    phase2 = await launchApp(userDataDir, '断言')
    const cdp = phase2.cdp
    await waitForTestId(cdp, 'story-card', '书架故事卡片')
    const opened = await clickTestId(cdp, 'story-card')
    check(opened === true, '点击故事卡片失败')
    await waitFor(
      () => evaluate(cdp, `document.querySelectorAll('.reader-paragraph').length > 0`),
      15000,
      '阅读器正文',
    )
    await waitFor(
      () =>
        evaluate(
          cdp,
          `document.querySelectorAll('.reader-paragraph').length === ${PARAGRAPHS.length}`,
        ),
      15000,
      '四段正文渲染',
    )
    await waitFor(
      () =>
        evaluate(
          cdp,
          `(() => {
            const image = document.querySelector('.reader-figure img')
            return image !== null && image.complete && image.naturalWidth === ${IMAGE_WIDTH}
          })()`,
        ),
      10000,
      '首张插图经 storiette-image:// 解码',
    )
    const initial = await evaluate(cdp, READER_METRICS_EXPRESSION)
    facts.initial = initial

    check(initial.paragraphCount === 4, `正文段落数不是 4：${initial.paragraphCount}`)
    check(near(initial.paragraphFontSize, 24), `正文字号不是 24px：${initial.paragraphFontSize}`)
    check(
      near(initial.paragraphLineHeight, 48),
      `行高不是 2.0（48px）：${initial.paragraphLineHeight}`,
    )
    check(initial.paragraphTextAlign === 'left', `正文不是左对齐：${initial.paragraphTextAlign}`)
    check(
      near(initial.paragraphTextIndent, 48),
      `首行缩进不是 2em（48px）：${initial.paragraphTextIndent}`,
    )
    check(
      initial.paragraphLineBreak === 'strict',
      `line-break 不是 strict：${initial.paragraphLineBreak}`,
    )
    check(near(initial.storyWidth, 560), `正文最大宽度不是 560px：${initial.storyWidth}`)
    check(near(initial.titleFontSize, 45.6, 0.8), `标题字号不是正文 ×1.9：${initial.titleFontSize}`)
    check(near(initial.metaFontSize, 16.8, 0.5), `元信息字号不是正文 ×0.7：${initial.metaFontSize}`)
    check((initial.metaText ?? '').includes('6–7 岁'), `元信息缺年龄带：${initial.metaText}`)
    check(
      ['勇气', '亲情', '成长', '约 80 字'].every((part) => (initial.metaText ?? '').includes(part)),
      `元信息标签/字数不符：${initial.metaText}`,
    )
    check((initial.wordCount ?? 0) > 0, '没有词组 span.word')
    check((initial.rubyCount ?? 0) > 0, '没有逐字 <ruby>')
    check(
      initial.rubyCount === initial.rtCount,
      `ruby 与 rt 数量不等：${initial.rubyCount}/${initial.rtCount}`,
    )
    check(near(initial.rtFontSize, 13.2, 0.2), `rt 不是 55%：${initial.rtFontSize}`)
    check(near(initial.rtPaddingLeft, 2.38, 0.15), `rt 左侧不是 0.18em：${initial.rtPaddingLeft}`)
    check(initial.figureCount === 2, `插图数量不是 2：${initial.figureCount}`)
    check(
      JSON.stringify(initial.childKinds) ===
        JSON.stringify(['p', 'figure', 'p', 'p', 'figure', 'p']),
      `插图未按 afterParagraph 穿插：${JSON.stringify(initial.childKinds)}`,
    )
    check(near(initial.figureWidth, 560), `插图未满栏：${initial.figureWidth}`)
    check(
      near(initial.imageHeight / initial.figureWidth, 0.75, 0.01),
      `插图不是 4:3：${initial.imageHeight}/${initial.figureWidth}`,
    )
    check(initial.imageRadius === '10px', `插图圆角不是 10px：${initial.imageRadius}`)
    check(initial.imageBorderWidth === '0px', `插图出现描边：${initial.imageBorderWidth}`)
    check(initial.imageShadow === 'none', `插图出现阴影：${initial.imageShadow}`)
    check(initial.captionCount === 0, '插图出现图注')
    check(
      near(initial.figureMarginTop, 72, 0.8),
      `插图上下留白不是 1.5×行高（72px）：${initial.figureMarginTop}`,
    )
    check(initial.imageReady === true, '插图未通过 storiette-image:// 解码')
    check(initial.stackLeak === false, '阅读器疑似泄露堆栈')
    check(initial.absolutePathLeak === false, '阅读器疑似泄露绝对路径')
    check(
      initial.rootBackground === 'rgb(244, 241, 232)',
      `日间背景不符：${initial.rootBackground}`,
    )
    check(initial.sizePressed === 'false,true,false', `默认字号不是中档：${initial.sizePressed}`)
    check(initial.pinyinPressed === 'true', '默认拼音没有开启')

    // 4. 字号三档 → 28px 并落库。
    await clickTestId(cdp, 'reader-size-l')
    await waitFor(
      () =>
        evaluate(
          cdp,
          `Number.parseFloat(getComputedStyle(document.querySelector('.reader-paragraph')).fontSize) === 28`,
        ),
      10000,
      '字号切到 28px',
    )
    const large = await evaluate(cdp, READER_METRICS_EXPRESSION)
    facts.largeFont = {
      paragraphFontSize: large.paragraphFontSize,
      paragraphLineHeight: large.paragraphLineHeight,
      titleFontSize: large.titleFontSize,
      metaFontSize: large.metaFontSize,
      figureMarginTop: large.figureMarginTop,
      storyWidth: large.storyWidth,
      sizePressed: large.sizePressed,
    }
    check(near(large.paragraphFontSize, 28), `大档字号不是 28px：${large.paragraphFontSize}`)
    check(near(large.paragraphLineHeight, 56), `大档行高不是 56px：${large.paragraphLineHeight}`)
    check(near(large.titleFontSize, 53.2, 0.8), `大档标题不是 ×1.9：${large.titleFontSize}`)
    check(near(large.metaFontSize, 19.6, 0.6), `大档元信息不是 ×0.7：${large.metaFontSize}`)
    check(
      near(large.figureMarginTop, 84, 0.8),
      `大档插图留白不是 1.5×行高：${large.figureMarginTop}`,
    )
    check(near(large.storyWidth, 560), `大档正文宽度漂移：${large.storyWidth}`)
    const afterFont = await fetchReaderSettings(cdp)
    facts.settingsAfterFont = afterFont
    check(afterFont?.fontSize === 'l', `字号未写库：${JSON.stringify(afterFont)}`)

    // 5. 夜间模式。
    await clickTestId(cdp, 'reader-night')
    await waitFor(
      () =>
        evaluate(
          cdp,
          `document.querySelector('[data-testid="reader-view"]').classList.contains('reader--night')`,
        ),
      10000,
      '夜间类生效',
    )
    const night = await evaluate(cdp, READER_METRICS_EXPRESSION)
    facts.night = {
      rootBackground: night.rootBackground,
      paragraphColor: night.paragraphColor,
      imageFilter: night.imageFilter,
      nightClass: night.nightClass,
      nightPressed: night.nightPressed,
    }
    check(night.nightClass === true, '夜间类未生效')
    check(night.rootBackground === 'rgb(38, 43, 34)', `夜间背景不符：${night.rootBackground}`)
    check(night.paragraphColor === 'rgb(231, 233, 220)', `夜间正文色不符：${night.paragraphColor}`)
    check(
      (night.imageFilter ?? '').includes('brightness(0.82)') &&
        (night.imageFilter ?? '').includes('saturate(0.9)'),
      `夜间插图滤镜不符：${night.imageFilter}`,
    )
    const afterNight = await fetchReaderSettings(cdp)
    facts.settingsAfterNight = afterNight
    check(afterNight?.nightMode === true, `夜间未写库：${JSON.stringify(afterNight)}`)

    // 6. 拼音开关：隐藏 rt、DOM 不卸载、零布局高度变化。
    const beforePinyin = await evaluate(
      cdp,
      `({
        doc: document.documentElement.scrollHeight,
        story: document.querySelector('.reader-story').getBoundingClientRect().height,
        ruby: document.querySelectorAll('.reader-story ruby').length,
        word: document.querySelectorAll('.reader-story .word').length,
      })`,
    )
    const pinyinClicked = await clickTestId(cdp, 'reader-pinyin')
    check(pinyinClicked === true, '点击拼音开关失败')
    await waitFor(
      () =>
        evaluate(
          cdp,
          `getComputedStyle(document.querySelector('.reader-story rt')).visibility === 'hidden'`,
        ),
      10000,
      '拼音关闭隐藏 rt',
    )
    const afterPinyin = await evaluate(
      cdp,
      `({
        doc: document.documentElement.scrollHeight,
        story: document.querySelector('.reader-story').getBoundingClientRect().height,
        ruby: document.querySelectorAll('.reader-story ruby').length,
        word: document.querySelectorAll('.reader-story .word').length,
        rtDisplay: getComputedStyle(document.querySelector('.reader-story rt')).display,
        rtVisibility: getComputedStyle(document.querySelector('.reader-story rt')).visibility,
        pressed: document.querySelector('[data-testid="reader-pinyin"]').getAttribute('aria-pressed'),
      })`,
    )
    facts.pinyinToggle = { beforePinyin, afterPinyin }
    check(
      afterPinyin.rtVisibility === 'hidden',
      `拼音关闭后 rt 未隐藏：${afterPinyin.rtVisibility}`,
    )
    check(afterPinyin.rtDisplay !== 'none', `拼音关闭后 rt 被卸载：${afterPinyin.rtDisplay}`)
    check(afterPinyin.ruby === beforePinyin.ruby, '拼音关闭后 ruby 被卸载')
    check(afterPinyin.word === beforePinyin.word, '拼音关闭后词组 span 被卸载')
    check(afterPinyin.pressed === 'false', '拼音 aria-pressed 未切换')
    check(
      afterPinyin.doc === beforePinyin.doc,
      `拼音开关造成文档高度变化：${beforePinyin.doc} → ${afterPinyin.doc}`,
    )
    check(
      Math.abs(afterPinyin.story - beforePinyin.story) <= 0.5,
      `拼音开关造成正文高度回流：${beforePinyin.story} → ${afterPinyin.story}`,
    )
    const afterPinyinSettings = await fetchReaderSettings(cdp)
    facts.settingsAfterPinyin = afterPinyinSettings
    check(
      afterPinyinSettings?.pinyinVisible === false,
      `拼音显隐未写库：${JSON.stringify(afterPinyinSettings)}`,
    )

    // 7. 打印弹层默认「保留拼音」跟随当前开关。
    const printClicked = await clickTestId(cdp, 'reader-print')
    check(printClicked === true, '点击打印入口失败')
    await waitFor(
      () => evaluate(cdp, `Boolean(document.querySelector('[role="dialog"]'))`),
      10000,
      '打印弹层打开',
    )
    const printDialog = await evaluate(
      cdp,
      `(() => {
        const dialog = document.querySelector('[role="dialog"]')
        return {
          includePinyin: dialog === null ? null : dialog.getAttribute('data-include-pinyin'),
          checkbox: dialog === null ? null : dialog.querySelector('input[type="checkbox"]')?.checked,
          text: dialog === null ? null : dialog.innerText,
        }
      })()`,
    )
    facts.printDialog = printDialog
    check(
      (printDialog.text ?? '').includes('保留拼音'),
      `打印弹层缺「保留拼音」：${printDialog.text}`,
    )
    check(
      printDialog.includePinyin === 'false',
      `打印默认拼音未跟随开关：${printDialog.includePinyin}`,
    )
    check(printDialog.checkbox === false, `打印弹层复选框状态不符：${printDialog.checkbox}`)
    await evaluate(cdp, `document.querySelector('.print-dialog-close')?.click()`)
    await waitFor(
      () => evaluate(cdp, `document.querySelector('[role="dialog"]') === null`),
      5000,
      '打印弹层关闭',
    )

    // 8. 滚动到中部后返回；再次进入应恢复偏好且从顶部开始。
    await evaluate(cdp, `window.scrollTo(0, 700)`)
    const scrolled = await evaluate(cdp, `window.scrollY`)
    facts.scrolledBeforeBack = scrolled
    check(scrolled > 0, `阅读器没有可滚动区域：${scrolled}`)
    await clickTestId(cdp, 'reader-back')
    await waitForTestId(cdp, 'library-view', '返回书架')
    await waitForTestId(cdp, 'story-card', '返回后的故事卡片')
    await clickTestId(cdp, 'story-card')
    await waitFor(
      () => evaluate(cdp, `document.querySelectorAll('.reader-paragraph').length > 0`),
      15000,
      '再次进入阅读器',
    )
    await waitFor(
      () =>
        evaluate(
          cdp,
          `Number.parseFloat(getComputedStyle(document.querySelector('.reader-paragraph')).fontSize) === 28`,
        ),
      10000,
      '再次进入恢复大字号',
    )
    const restored = await evaluate(cdp, READER_METRICS_EXPRESSION)
    facts.restored = {
      paragraphFontSize: restored.paragraphFontSize,
      nightClass: restored.nightClass,
      rtVisibility: restored.rtVisibility,
      scrollY: restored.scrollY,
      sizePressed: restored.sizePressed,
      nightPressed: restored.nightPressed,
      pinyinPressed: restored.pinyinPressed,
    }
    check(near(restored.paragraphFontSize, 28), `再次进入字号未恢复：${restored.paragraphFontSize}`)
    check(restored.nightClass === true, '再次进入夜间未恢复')
    check(restored.rtVisibility === 'hidden', '再次进入拼音隐藏未恢复')
    check(
      restored.sizePressed === 'false,false,true',
      `再次进入字号按钮未回显：${restored.sizePressed}`,
    )
    check(restored.nightPressed === 'true', '再次进入夜间按钮未回显')
    check(restored.pinyinPressed === 'false', '再次进入拼音按钮未回显')
    check(restored.scrollY === 0, `再次进入未从顶部开始：scrollY=${restored.scrollY}`)

    // 9. 880×600：工具栏换行能力、无横向溢出、正文可用。
    await phase2.cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 880,
      height: 600,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const layout = await evaluate(cdp, LAYOUT_880_EXPRESSION)
    facts.layout880x600 = layout
    check(
      layout.innerWidth === 880 && layout.innerHeight === 600,
      `视口未生效：${layout.innerWidth}×${layout.innerHeight}`,
    )
    check(layout.horizontalOverflow === false, `880×600 横向溢出：${layout.scrollWidth}px`)
    check(layout.toolbarFlexWrap === 'wrap', `工具栏不允许换行：${layout.toolbarFlexWrap}`)
    check(layout.toolbarInViewport === true, '880×600 工具栏超出视口')
    check(layout.buttonsInViewport === true, '880×600 工具栏按钮超出视口')
    check((layout.toolbarHeight ?? 999) <= 140, `880×600 工具栏过高：${layout.toolbarHeight}`)
    check(
      typeof layout.storyWidth === 'number' && layout.storyWidth > 400 && layout.storyWidth <= 560,
      `880×600 正文宽度不可用：${layout.storyWidth}`,
    )
    check(near(layout.paragraphFontSize, 28), `880×600 字号漂移：${layout.paragraphFontSize}`)

    // 10. 删除故事后从书架进入：中文错误态，无堆栈/路径，可返回。
    await clickTestId(cdp, 'reader-back')
    await waitForTestId(cdp, 'library-view', '错误用例：返回书架')
    await waitForTestId(cdp, 'story-card', '错误用例：卡片仍在 DOM')
    await deleteStory(userDataDir)
    await clickTestId(cdp, 'story-card')
    await waitForTestId(cdp, 'reader-error', '阅读器错误态')
    const errorState = await evaluate(cdp, ERROR_EXPRESSION)
    facts.errorState = errorState
    check(errorState.hasError === true, '缺少阅读器错误态')
    check((errorState.text ?? '').includes('故事不存在'), `错误文案不是中文：${errorState.text}`)
    check((errorState.text ?? '').includes('返回书架'), `错误态缺少返回：${errorState.text}`)
    check(errorState.hasReaderBody === false, '错误态仍渲染正文')
    check(errorState.stackLeak === false, '错误态泄露堆栈')
    check(errorState.absolutePathLeak === false, '错误态泄露路径')
    check((errorState.text ?? '').includes('E_NOT_FOUND') === false, '错误态泄露错误码')
    await clickTestId(cdp, 'reader-error-back')
    await waitForTestId(cdp, 'empty-library', '错误态返回空书架')
  } finally {
    if (phase2 !== null) {
      facts.secondExit = await shutdownApp(phase2)
    }
    if (app !== null) {
      facts.firstExit = await shutdownApp(app)
    }
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
  }
}

async function main() {
  await probeReader()

  console.log('\n[reader-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[reader-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log(
    '\n[reader-smoke] 通过：24px/2.0/560px、ruby 逐字、字号三档、夜间、拼音零回流、打印默认值、偏好恢复、880×600、中文错误态',
  )
}

await main()
