# 发布 APK

日常修改开 PR，`android-pipeline` 自动跑核心测试，并试着打包一次 APK。这次打包用的是一次性的签名，不会公开。

同一套代码发布两个独立的 App，各有自己的 Release：`v<版本>` 是 Gemini 版，`guangzhou-v<版本>` 是千问版（通义千问）。包名不同，互不覆盖；「Latest」永远指向 Gemini 版。

合入 `main` 后，同一套流程会对合并后的提交再跑一次。如果当前版本还没有发布，就用正式签名打包，确认签名证书和手机上已经装的一样，再上传到 GitHub Release，下载回来核对 SHA-256。带 `-preview`、`-alpha`、`-beta`、`-rc` 的版本标记为预览版。

## 发布一次更新

1. 完成功能或修复。
2. 只用这条命令改版本号和更新说明：

   ```sh
   python3 android/bump_version.py 0.2.0 --note "用户会看到的变化" --gz-note "千问版用户会看到的变化"
   ```

   可以写多条 `--note` 和 `--gz-note`；不写 `--gz-note` 时，千问版用同样的说明。千问版的说明写在 `android/notes/guangzhou/<版本>.md`，附上 `android/notes/INSTALL-guangzhou.md`。版本号只存在 `android/AndroidManifest.xml`（`versionName`，`versionCode` 自动加一），会同步到 `package.json`；说明写在 `android/notes/<版本>.md`，后面自动附上 `android/notes/INSTALL.md` 里的安装说明。

3. 提交 PR，等检查通过后合入 `main`。
4. 在 [Actions](https://github.com/FeeChain/zizi-stories/actions/workflows/pipeline.yml) 看结果；安装包出现在 [Releases](https://github.com/FeeChain/zizi-stories/releases)。

不改版本号的修改只测试，不会重新发布。已经公开的版本不会被覆盖：有修复就发新版本。

## 签名（只需设置一次）

Android 只接受同一把钥匙签名的更新：换了钥匙，旧手机就只能卸载重装，书和字库会丢。正式发布用 `signing/release.jks`。它被 `.gitignore` 挡在仓库外面；它的证书指纹写在 `android/release-cert.sha256`，流水线发布前会核对，对不上就不发布。

第一次发布前，在你自己的终端里运行。在 Mac 上，密码由脚本随机生成，直接存进登录钥匙串（「zizi-stories release key」），谁都不用输入、记住或看到；在别的系统上由你输入。

```sh
JAVA_HOME=<JDK 目录> bash android/make_release_key.sh
```

它会生成钥匙，把证书指纹写进 `android/release-cert.sha256`，再把钥匙和密码存进仓库的 Actions secrets（`ZIZI_KEYSTORE_BASE64`、`ZIZI_KEYSTORE_PASSWORD`）。之后提交 `android/release-cert.sha256`。

- **把 `signing/release.jks` 另外拷一份**（U 盘或网盘）。密码在钥匙串里，跟着 Time Machine 备份；想更保险，可以在「钥匙串访问」里把它抄进密码管理器。GitHub 上的 secrets 只能用、不能取回，钥匙和密码都丢了，就再也发不出能覆盖安装的更新。
- **GitHub 账号要开两步验证**：钥匙存在 GitHub 上，账号被盗就可能被偷走。
- Secrets 在网页和日志里都看不到；fork 和别人提的 PR 拿不到它，只有 `main` 上的发布步骤能用。
- `signing/development.jks` 是本机开发和模拟器用的，`android/build.py` 不设 `ZIZI_KEYSTORE` 时自动用它，不会拿去发布。
- 两个 App 用同一把钥匙签名，流水线分别核对。
- 别人 fork 后想发布自己的版本：用同一个脚本生成**自己的**钥匙，传入自己的仓库名；再把 `android/AndroidManifest.xml` 里的 `package` 和 `android/build.py` 里千问版的包名改成自己的，否则它和这里发布的 App 包名相同、签名不同，两个装不到同一台手机上。

## 失败与重跑

- 测试或打包失败：在 Actions 里打开失败的步骤，修好后更新 PR。
- 提示没有签名密钥：按上面「签名」设置好，再在 Actions 里 **Re-run all jobs**，或者用 **Run workflow** 选 `main` 重跑。
- 提示签名证书对不上：说明 secrets 里的钥匙和 `android/release-cert.sha256` 不是同一把，什么也没发布。用备份的 `release.jks` 重新设置 secrets 再重跑。

普通检查只有仓库读取权限；只有 `main` 上的发布步骤拿到 `contents: write`。PR 不会发布。

## 本地构建

见 [DEVELOPMENT.md](DEVELOPMENT.md#构建-apk)。
