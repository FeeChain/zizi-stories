# 发布 APK

日常修改开 PR，`android-pipeline` 自动跑核心测试，并试着打包一次 APK。这次打包用的是一次性的签名，不会公开。

合入 `main` 后，同一套流程会对合并后的提交再跑一次。如果当前版本还没有发布，就用正式签名打包，确认签名证书和手机上已经装的一样，再上传到 GitHub Release，下载回来核对 SHA-256。带 `-preview`、`-alpha`、`-beta`、`-rc` 的版本标记为预览版。

## 发布一次更新

1. 完成功能或修复。
2. 只用这条命令改版本号和更新说明：

   ```sh
   python3 android/bump_version.py 0.2.0 --note "用户会看到的变化"
   ```

   可以写多条 `--note`。版本号只存在 `android/AndroidManifest.xml`（`versionName`，`versionCode` 自动加一），会同步到 `package.json`；说明写在 `android/notes/<版本>.md`，后面自动附上 `android/notes/INSTALL.md` 里的安装说明。

3. 提交 PR，等检查通过后合入 `main`。
4. 在 [Actions](https://github.com/FeeChain/zizi-stories/actions/workflows/pipeline.yml) 看结果；安装包出现在 [Releases](https://github.com/FeeChain/zizi-stories/releases)。

不改版本号的修改只测试，不会重新发布。已经公开的版本不会被覆盖：有修复就发新版本。

## 签名（只需设置一次）

Android 只接受同一把钥匙签名的更新。换了钥匙，旧手机就只能卸载重装，书和字库会丢。所以发布用的是本机的 `signing/development.jks`：它被 `.gitignore` 挡在仓库外面，证书指纹写在 `android/release-cert.sha256`，流水线发布前会核对，对不上就不发布。

在本机的项目目录里运行这两条，把钥匙交给 GitHub Actions：

```sh
base64 -i signing/development.jks | gh secret set ZIZI_KEYSTORE_BASE64 --repo FeeChain/zizi-stories
```

```sh
gh secret set ZIZI_KEYSTORE_PASSWORD --repo FeeChain/zizi-stories --body android
```

（`android` 是 `android/build.py` 里本地开发钥匙的默认密码。）

**把 `signing/development.jks` 另外备份一份**，比如放进加密的 U 盘或密码管理器。丢了它，就再也发不出能覆盖安装的更新。

## 失败与重跑

- 测试或打包失败：在 Actions 里打开失败的步骤，修好后更新 PR。
- 提示没有签名密钥：按上面「签名」设置好，再在 Actions 里 **Re-run all jobs**，或者用 **Run workflow** 选 `main` 重跑。
- 提示签名证书对不上：说明用错了钥匙，什么也没发布。换回原来的 `development.jks` 再重跑。

普通检查只有仓库读取权限；只有 `main` 上的发布步骤拿到 `contents: write`。PR 不会发布。

## 本地构建

见 [README](README.md#构建-apk)。
