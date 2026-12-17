# temp-pages

パスワードで保護したページを、GitHub Pages で一時的に公開する場所。

- ページの中身は、パスワードで暗号化してから置く。リポジトリは公開だが、置いてあるのは暗号文だけ。
- 見る人は、ブラウザーでパスワードを入れて開く。復号はブラウザーの中で行う(PBKDF2 で鍵を作り、AES-GCM で復号)。
- ページごとに期限を付ける。期限を過ぎると、ページは「公開は終了しました」とだけ表示する。毎日 0:30(日本時間)の定期処理で、期限切れのページのファイルを消す。

## 守れる範囲

簡易的な保護で、多少漏れてもよい情報だけを置く。

- パスワードを知っている人は、誰でも見られる。
- ページを消しても、リポジトリの履歴には暗号文が残る。弱いパスワードだと、時間をかければ解かれる。
- 「この端末で覚える」を選ぶと、パスワードはブラウザーに保存される。同じ `s-thogo.github.io` の、ほかのページからも読める場所に入る。
- ページの URL には、推測しにくい名前を付ける。検索エンジンに載らないよう `noindex` を付けている。

## ブランチ

| ブランチ | 中身 |
| --- | --- |
| `main` | 道具(`tools/`)と定期処理(`.github/workflows/`) |
| `gh-pages` | 公開するページ。`p/<名前>/index.html` に 1 ページずつ置く。GitHub Pages はここから配信する |

## 使い方

Node 20 以降が要る(ほかに入れるものは無い)。

### パスワード

macOS のキーチェーンに、サービス名 `temp-pages`・アカウント名 `default` で入れておく。

```sh
security add-generic-password -U -s temp-pages -a default -w
```

最後の `-w` のあとに何も書かないと、パスワードを聞かれる。キーチェーンを使わない場合は、環境変数 `TEMP_PAGES_PASSWORD` に入れる。

パスワードを変えると、それまでに置いたページは古いパスワードでしか開けない。開けるようにするには `update` で置き直す。

### ページを置く

```sh
node tools/pages.mjs add page.html            # 14 日後まで
node tools/pages.mjs add page.html --days 3   # 3 日後まで
node tools/pages.mjs add notes.md             # .md と .txt は、文字をそのまま見せるページにする
```

表示された URL を、見せたい人に渡す。反映まで 1 分ほどかかる。

`gh-pages` の作業用の取り出しは、`.site/` に自動で作る(場所は環境変数 `TEMP_PAGES_SITE` で変えられる)。

### そのほか

```sh
node tools/pages.mjs list                          # 一覧(題名・期限・URL)
node tools/pages.mjs update <名前> page.html       # 中身を差し替える(期限はそのまま)
node tools/pages.mjs update <名前> page.html --days 7   # 中身と期限を変える
node tools/pages.mjs remove <名前>                 # すぐ消す
```
