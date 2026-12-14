# 字字故事（暂定名）

把孩子认识的字，变成他能**自己一个字一个字读完**的小书。

- 字库由家长手动维护，分两级：「正在学的」和「认识的」。可以加单字，也可以加整词、名字、地名（比如「港铁」「海洋公园」整个当一个词用）。
- 每本书 4–8 页（默认 6 页），每页一张完整的图，配**一句**大字。书里每个字都必须来自字库，App 会逐字检查（包括每页只有一句），不合格就让 AI 改，改不好就不用。
- 第一版只用简体字。繁体字的支持（万能字繁体名单、写作时的字形要求）在代码里留了位置，界面上先不开放。
- 故事用书面语，发生在香港（港铁、巴士、叮叮车、茶餐厅、海滩、行山……），背景图也画香港。
- 同一套代码出两个独立的 App：**字字故事**（香港，用 Gemini）和 **字字故事·广州**（给内地家庭，用通义千问：故事发生在广州，坐地铁、喝早茶、逛花市、珠江边……背景画广州）。两个 App 包名不同、分开发布，可以装在同一台手机上，互不覆盖。「设置」里也能改故事发生的地方。
- 实在编不出来时，才会临时用到「万能字」名单里的字（我、你、是、的……），并在预览时告诉家长用了哪些。
- 图是拼出来的：一张背景，加上 0–3 张透明底的角色或物品贴纸，叠成一整张。贴纸由 Gemini 直接画成透明底，不用抠图；通义千问画在纯白底上，App 自动去掉白底。素材存在自建的素材库里，以后的书反复用，同一个角色长得一样。
- 画面要明亮：写故事的 AI 会给角色和物品挑浅一点、亮一点的颜色（比如浅棕色的熊），画图时也要求光线明亮、颜色明快。某张图太暗，就在「素材」里把描述的颜色改浅，再「按描述重新生成」。
- 贴图按真实大小摆：人和大动物大，猫狗中等，鸟、皮球这类小；在树上、天上的东西放在高处。站在地上的贴图脚下有一点淡淡的影子。每页仍然是背景加贴图拼出来的，不会让 AI 把整页重画成一张。
- 没有默认画风。素材只记它的画面描述，以后孩子有偏好了再加「指定画风」（数据里已经留了 `style` 字段）。

## 下载安装

Android 手机，点开安装包安装。第一次会提示允许浏览器「安装未知应用」。

- **字字故事**（香港）：到 [Releases](https://github.com/FeeChain/zizi-stories/releases/latest) 下载最新的 `zizi-stories-<版本>.apk`。在香港用 Gemini 编书、画图时，手机要开着 VPN：Google 的 Gemini API 不对香港开放。
- **字字故事·广州**（内地）：在 [Releases](https://github.com/FeeChain/zizi-stories/releases) 里找 `guangzhou-v<版本>`，下载 `zizi-stories-guangzhou-<版本>.apk`。用通义千问，不用翻墙；阿里云百炼的 Key 在「设置 → 文字 AI」粘贴一次，图片也一起用上。
- 更新时直接装新版本覆盖，书、字库和素材都会保留。**不要先卸载**：卸载会删掉手机里的所有数据。
- iPhone 装不了 APK。

## 用法

1. **字库**：先在「认识的」里加孩子已经认识的字，在「正在学的」里加这阵子在学的。点一个字可以挪到另一级或删掉。页面底部有「万能字参考名单」，认识了哪个就照常加进字库，不会自动加。
2. **设置**：香港版文字和图片默认都是 Gemini，广州版都是通义千问。文字和图片是同一个服务时，Key 粘贴一次两边都能用。也可以换别的服务。Key 加密保存在手机里，只发给你填的那个地址；换了地址要重新填。
3. **编故事**：选这次要练的字（随机 / 自己挑 / 不指定）、主题、页数，点「编一本」。**先只出文字**：每页一句，下面写着这页用哪张背景、哪些贴图，哪些是要新画的。满意就点「就用这个，开始画图」；不满意点「换一稿」（换书名和情节）。画好后进预览：不要了 / 再来一本 / 保存。
4. **复制粘贴模式**：不想填 Key，就把「编故事」里的文字改成「复制粘贴」。复制那段话发给 Gemini、豆包、Kimi、DeepSeek 等聊天 App，再把回答整个粘贴回来，点「检查」。不合格时可以「复制修改意见」发回给 AI。
5. **素材**：没画成的素材会出现在「待补图」：可以用图片 AI 生成，也可以复制描述去别处生成后「导入图片」（纯色背景会自动去掉）。点开一张贴图可以改它「在画面里的大小」（大 / 中 / 小）。换了图或改了大小，用到它的书会自动重新拼图。
6. **备份**：卸载 App 会删掉所有数据。换手机或重装前，在「设置 → 备份」导出一份，之后可以恢复（恢复是合并，不会删掉手机里已有的东西）。

支持的文字 AI：DeepSeek、通义千问、Kimi、豆包（火山方舟）、OpenAI、Gemini、Claude，以及任何 OpenAI 兼容接口。图片 AI：Gemini、OpenAI、豆包 Seedream，以及 OpenAI 兼容接口。Claude 的几个新模型默认开启了服务端的拒答回退（`fallbacks: "default"`）。

**默认就是最省事的用法：文字和图片都用 Gemini，填同一个 Key。** 文字用 `gemini-flash-latest`（OpenAI 兼容接口）；图片用 `gemini-nano-banana-3`（Gemini 自己的接口），这是实测里唯一能画出真透明底的 Gemini 模型，其他几个只会画一个假的灰白格子。贴纸要正方形透明底，背景要 4:3 横图。图片模型换成别的时，贴纸会改要白底，再由 App 抠掉。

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
python3 android/build.py --edition gz   # → build/android-gz/zizi-stories-guangzhou-0.2.0.apk（广州版）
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
  js/edition.js     这是哪个 App（香港 / 广州），打包时替换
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

## 许可

MIT，见 [LICENSE](LICENSE)。
