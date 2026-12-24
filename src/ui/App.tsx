/** 立ち上げ時の仮の画面。Phase 1 から、時計の画面に置き換える。 */
export function App() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-bold text-accent">Watch Lens</h1>
      <p className="mt-2 text-lg">See inside every tick.</p>
      <p className="mt-6 text-muted">
        機械式時計を部品から組み立て、1 ビートずつ進めて・戻して、力の伝わり方をのぞく教材です。開発中のため、まだ時計は動きません。
      </p>
    </main>
  );
}
