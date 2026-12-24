# Watch Lens

**See inside every tick.** — [English](README.md)

機械式時計を部品から組み立て、1 ビートずつ進めて・戻して、内部の力の伝わり方をのぞくブラウザー教材です。Z80 CPU を 1 命令ずつのぞく [Z80 Lens](https://github.com/rex0220/z80-lens) の姉妹作です。

> **開発中です。** 今は Phase 2（時計完成）です。4 つの見本の時計が、画面で 1 ビートずつ進み、戻ります。画面の文は、日本語と英語を切り替えられます。物理の値は、桁を合わせた仮の値で、実機の測定値ではありません。

## 目指すもの

- 歯車・ゼンマイ・脱進機を、部品と接続の JSON で自由に組み合わせる
- `Step` で 1 ビート進め、`Step Back` で 1 ビート戻す
- トルクの伝わる経路と、いま起きたことの解説を見る
- 部品を外す、油を切らすなどの故障を試し、URL で共有する

## 開発

Node.js 22.12 以上（23 を除く）が要ります。

```sh
npm install
npm run dev        # 開発用の画面
npm run typecheck
npm run lint
npm test
npm run build
```

要件は [docs/requirements.md](docs/requirements.md)、設計は [docs/architecture.md](docs/architecture.md) にあります。

## ライセンス

[MIT](LICENSE)
