// 覚えておく設定（docs/architecture.md 5.10）。localStorage が使えないブラウザーの設定でも、覚えないだけで動く。

const PREFIX = 'watch-lens-';

export function recall(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    // 覚えられなくても、画面は動く
  }
}
