# 逐句跟读（微信小程序）

导入视频 + 字幕，一句一句听、跟读打分；看到不会的词点一下收进生词本，按记忆曲线背。

## 怎么用

1. **导入**：首页「＋ 导入」，先选视频（相册或聊天），再选 .srt 字幕（发到微信「文件传输助手」最方便）。中英双行的字幕自动拆成原文和译文；只有英文的，第一次打开会自动翻译成中文（也可以点「暂无译文」再翻）
2. **精选**：VOA Learning English「Let's Learn English」Level 2 全部 30 课，点一课复制这一课的官网网址，到浏览器里下载视频和字幕再导入
3. **逐句学**：盲听、显示、跟读（录音 + 腾讯云打分）、AI 讲解、笔记、听写；工具栏有 AB 复读、视频蒙版、延迟揭晓、跳过空白、编辑导出、重点词汇
4. **收生词**：点当前句里的单词，看音标和意思、听发音、AI 释义，「加入生词本」。带重音的词（résumé）按 resume 查
5. **背单词**（资料页 / 首页提醒）：
   - 学新词：学习（看词、听音、看原句，可以跳回视频里这一句）→ 英义（看英文选中文）→ 选英（看中文选英文）→ 拼写（中文意思 + 原句挖空）
   - 复习：英义 → 选英 → 拼写。全对往后排，错一次退一档，错两次以上回到第一档
   - 记忆曲线：1 → 2 → 4 → 7 → 15 → 30 → 60 天，连续 7 轮全对算掌握。资料页有记忆曲线图和接下来 7 天的复习量
   - 每天新学几个可以改（5 / 10 / 15 / 20 / 30），学完还能「再学一组」；早就会的词标成「熟词」不背；生词本可以导出成文字
6. **难句**：跟读打分低于 70 分的句子自动记在资料页「难句」里，点一下回去再练，练到 70 分以上就出去了
7. **我的**：连续学习天数、累计天数、练过的句子、生词、已掌握的词、笔记、待练难句

学习记录只存在手机本机（微信缓存）。

## 第一次运行

1. 用微信开发者工具导入本项目，在 `project.config.json` 里把 `appid` 换成你自己的小程序 AppID（默认是游客号，不能用云开发）
2. 开通云开发，运行 `node tools/setup-cloud.js <你的环境ID>`，环境 ID 会写进 `config.js`
3. 上传并部署云函数 `cloudfunctions/transcribe`，在它的环境变量里填 `TENCENT_SECRET_ID`、`TENCENT_SECRET_KEY`、`SOE_APPID`（腾讯云账号的 APPID，跟读打分用）。密钥不要写进代码

腾讯云的语音合成、口语评测、机器翻译要在你自己的账号里开通，可能收费。

## 代码

| 文件 | 干什么 |
| --- | --- |
| `utils/fr-store.js` | 本机存储（键都以 `fr_` 开头）：材料、字幕、进度、生词本、背单词计划、笔记、难句、设置 |
| `utils/words.js` | 背单词规则：单词写法（去重音）、记忆曲线、每天新学、出题、旧数据迁移（纯函数，node 能测） |
| `utils/srt.js` | 解析 .srt |
| `utils/voice.js` | 读音：云端合成，存在手机里下次直接播 |
| `utils/cloud.js` | 调云函数：查词、读音、翻译、AI |
| `utils/soe-client.js` | 跟读打分（腾讯云口语评测） |
| `pages/home` | 首页：最近学习、导入、背单词提醒 |
| `pages/feat` | 精选：VOA Level 2 课程网址 |
| `pages/player` | 播放页：逐句播放、跟读、点词、讲解、笔记、听写、编辑导出 |
| `pages/words` | 背单词：学新词 / 复习 |
| `pages/lib` | 资料：背单词卡片、记忆曲线、生词本、难句、笔记 |
| `pages/me` | 我的：统计、清空记录 |
| `cloudfunctions/transcribe` | 云函数：`lookup` 查词、`tts` 读音、`translate` 翻译、`chat` AI、`soe` 打分。AI 密钥在 `ai-secret.json`，不进仓库 |

`utils/vocab.js`、`utils/store.js`、`utils/stats.js`、`utils/syllable.js`、`utils/picture.js`、`utils/spell.js` 是早先背单词版留下的，跟读版页面没用到，测试还在跑。

## 测试

```
node tests/words.test.js
node tests/static-check.test.js
node tests/cloud-transcribe.test.js
node tests/speak.test.js
```

上传：`VERSION=2.4.0 node tools/publish.js "说明"`（不写 VERSION 会在本机 `.version` 上加 1）。改了云函数要另外部署：`cli.bat cloud functions deploy --env <环境> --names transcribe --remote-npm-install --project <项目>`。

## 许可证

代码用 [MIT](LICENSE) 许可证。查词用的 `cloudfunctions/transcribe/dict.json.gz` 由 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT）整理而来，见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
