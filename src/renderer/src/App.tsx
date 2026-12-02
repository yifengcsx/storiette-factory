/**
 * 渲染层外壳占位。书架/创作台/阅读器/设置在 27–30 号票实现；
 * 本票只验证 electron-vite + React + Tailwind 管线可用。
 */
export function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F4F1E8] text-[#2E2A24]">
      <h1 className="font-serif text-4xl tracking-wide">小故事工坊</h1>
      <p className="text-sm text-[#7A7468]">脚手架已就绪，故事功能将在后续票据接入。</p>
    </main>
  )
}
