# 字字故事

把孩子认识的字，写成他能自己读完的小书。

家长把孩子认识的字放进「字库」，App 请 AI 编一本 4–8 页的小书：每页一张图、一句话，书里每个字都来自字库。

## 下载

只有 Android 版。下载后在手机上点开安装：

- [Gemini 版](https://github.com/FeeChain/zizi-stories/releases/download/v0.2.0/zizi-stories-0.2.0.apk)：用 Google Gemini，手机要能连上 Google。
- [千问版](https://github.com/FeeChain/zizi-stories/releases/download/guangzhou-v0.2.0/zizi-stories-guangzhou-0.2.0.apk)：用阿里云通义千问，在国内不用翻墙。

两个版本功能一样，可以装在同一台手机上。

## 使用

1. **设置**：粘贴 AI 的 Key，文字和图片共用这一个。Gemini 的 Key 在 [Google AI Studio](https://aistudio.google.com/apikey) 申请，千问的在 [阿里云百炼](https://bailian.console.aliyun.com/) 申请。
2. **字库**：加孩子认识的字，用空格隔开。
3. **编故事**：选字、主题和页数，点「编一本」。文字满意后点「就用这个，开始画图」，等一两分钟。
4. **书架**：点开书，翻页读。

做书的时候请留在 App 里，切到别的 App 可能会失败。更新时直接装新版本，**不要先卸载**：卸载会删掉书和字库。

---

开发和构建见 [DEVELOPMENT.md](DEVELOPMENT.md)，发布流程见 [RELEASING.md](RELEASING.md)。MIT 许可。
