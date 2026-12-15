# 开发

普通用户看 [README](README.md) 就够了。这里是构建、测试和代码结构。

## 支持的 AI

支持的文字 AI：DeepSeek、通义千问、Kimi、豆包（火山方舟）、OpenAI、Gemini、Claude，以及任何 OpenAI 兼容接口。图片 AI：Gemini、OpenAI、豆包 Seedream，以及 OpenAI 兼容接口。Claude 的几个新模型默认开启了服务端的拒答回退（`fallbacks: "default"`）。

Gemini 版默认文字和图片都用 Gemini，千问版默认都用通义千问，各填一个 Key 就行。 文字用 `gemini-flash-latest`（OpenAI 兼容接口）；图片用 `gemini-nano-banana-3`（Gemini 自己的接口），这是实测里唯一能画出真透明底的 Gemini 模型，其他几个只会画一个假的灰白格子。贴纸要正方形透明底，背景要 4:3 横图。图片模型换成别的时，贴纸会改要白底，再由 App 抠掉。

实测（2026-12-14，模拟器 + 真 Gemini）：6 页的书写字约 15–30 秒，第一稿基本都能通过逐字检查；新图三张一起画，4 张约 24 秒，单张 13–19 秒；已有的角色和背景直接复用，不再画。

## 构建 APK

不需要 Gradle，用 Android SDK 里的 aapt2 / javac / d8 / zipalign / apksigner 直接打包，和口袋字卡一样。

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_SDK_ROOT=/path/to/android-sdk
# 如果 platform 和 build-tools 不在 SDK 的标准位置，再加这两个：
export ANDROID_JAR=/path/to/android-35/android.jar
export ANDROID_BUILD_TOOLS=/path/to/build-tools/35.0.0
python3 android/build.py                # → build/android/zizi-stories-0.2.0.apk
python3 android/build.py --debug        # → build/android-debug/zizi-stories-0.2.0-debug.apk
python3 android/build.py --edition gz   # → build/android-gz/zizi-stories-guangzhou-0.2.0.apk（千问版）
```

两个 App 只差三样：包名（`app.zizistories` / `app.zizistories.guangzhou`）、App 名字，以及 `js/edition.js` 决定的默认地方和 AI 服务。

第一次打包会在 `build/signing/development.jks` 生成签名。**这个文件要留着**：以后的新版本必须用同一个签名才能覆盖安装，签名丢了只能卸载重装（数据会没，除非先导出备份）。也可以用自己的签名：设置 `ZIZI_KEYSTORE`、`ZIZI_KEY_ALIAS`、`ZIZI_KEYSTORE_PASSWORD`。

## 开发和测试

```bash
npm test                 # 逐字检查、改稿流程、素材规划、拼图、存储和备份
python3 dev/mock_ai.py   # 假的 AI 服务，不花钱
```

Debug 版也可以用真的 Gemini 或通义千问，但 Key 不进 App（千问的用法写在 `dev/ai_proxy.py` 开头）：在电脑上运行 `python3 dev/ai_proxy.py`（从环境变量 `GEMINI_API_KEY` 读 Key，只监听本机），两个服务都保持「Gemini」，文字地址改成 `http://10.0.2.2:8791/v1beta/openai`，图片地址改成 `http://10.0.2.2:8791/v1beta`，Key 都填 `mock-key-zizi`。

Debug 版可以连电脑上的假服务：两个服务都选「其他（OpenAI 兼容接口）」，地址填 `http://10.0.2.2:8790/v1`（模拟器里电脑的地址），模型随便填，Key 填 `mock-key-zizi`。假服务的第一稿故意用了字库外的字，用来走一遍改稿流程。正式版只允许 https。

浏览器里也能打开 `app/www/index.html` 看界面，但只能用复制粘贴模式，也不能自动画图。

发布新版本见 [RELEASING.md](RELEASING.md)：合入 `main` 并提升版本号后，GitHub Actions 自动打包、签名并发布到 Releases。

## 安全

- Key 用 Android Keystore 的 AES-GCM 加密后存在手机里，和服务地址绑定；网页部分拿不到 Key，请求由原生代码代发，只发给保存 Key 时的那个地址。
- `allowBackup=false`，Key 和数据不会进系统备份；导出的备份文件里也没有 Key。
- AI 返回的文字和备份文件里的内容都会先检查、转义再显示；图片只接受 png / jpeg / webp。
- 给别人用的版本需要的功能（Key 只用一次、只在本次打开时有效、泄漏提醒）在代码里留了位置（`KeyVault.POLICY_SESSION`、设置里的 `keyPolicy`），现在没有打开。

## 目录

```
android/            原生外壳：WebView、加密 Key、网络请求、打包脚本
  bump_version.py   改版本号、写更新说明
  notes/            每一版的更新说明
.github/workflows/  测试、打包、发布 APK
app/www/            界面和全部逻辑（原生 JS，无依赖）
  js/edition.js     这是哪个 App（Gemini 版 / 千问版），打包时替换
  js/han.js         分词和逐字检查、万能字名单
  js/prompt.js      给 AI 的要求、解析回答、改稿意见、素材描述
  js/providers.js   各家 AI 的请求格式
  js/generate.js    写稿 → 检查 → 改稿；把画面安排到素材库
  js/compose.js     去背景、裁边、把背景和贴纸拼成一张图
  js/store.js       IndexedDB 存储、备份导入导出
  js/bridge.js      和原生代码通信
  js/app.js         各个页面
dev/mock_ai.py      假的 AI 服务
dev/ai_proxy.py     让模拟器用真的 AI 服务（Key 只在电脑上）
tests/              node:test 测试
```

