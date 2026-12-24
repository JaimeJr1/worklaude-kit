// How the installers are made: `npm run dist` in this folder (on a Mac: dmg and zip; on Windows: the setup program).
// Signing is a switch. With Apple's keys in the environment (CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY, APPLE_API_KEY_ID,
// APPLE_API_ISSUER) or Microsoft's (WL_AZURE, see below) the same build comes out signed; without them it works the same,
// but people have to allow it by hand, and a Mac copy can't update itself (main.mjs reads `signed` below).
const mac = !!process.env.CSC_LINK, azure = process.env.WL_AZURE ? JSON.parse(process.env.WL_AZURE) : null; // {publisherName, endpoint, certificateProfileName, codeSigningAccountName}
const next = process.env.WL_NEXT_VERSION; // the installer test makes a second, newer build in dist-next, to update to
if (mac && !["APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER"].every(k => process.env[k])) throw new Error("CSC_LINK is set but Apple's API key isn't: Apple wouldn't check the app, and people couldn't open it");

export default {
  appId: "io.github.workamigo", // never changes, whatever the app is called
  productName: "Workamigo", copyright: "Workamigo",
  directories: {output: next ? "dist-next" : "dist", buildResources: "build"},
  files: ["main.mjs", "preload.cjs", "package.json", "lib/*.mjs", "page/**", "icon/icon.png", "icon/icon.ico", "!**/*.map"], // a list of what goes in: no tests, no stand-ins
  extraMetadata: {signed: {darwin: mac, win32: !!azure}, ...(next ? {version: next} : {})},
  npmRebuild: false, asar: true,
  electronFuses: { // the program can't be used to run anything else
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true, enableEmbeddedAsarIntegrityValidation: true,
    grantFileProtocolExtraPrivileges: false, enableCookieEncryption: false, resetAdHocDarwinSignature: true}, // cookies: there are none, and a Mac would ask for the keychain password
  publish: {provider: "github", owner: "Workamigo", repo: "workamigo.github.io"}, // built into every copy: it can't change later
  mac: {category: "public.app-category.productivity", icon: "icon/icon.icns", target: [{target: "dmg", arch: "universal"}, {target: "zip", arch: "universal"}], artifactName: "Workamigo-mac.${ext}",
    hardenedRuntime: true, notarize: mac, ...(mac ? {entitlements: "build/signed.plist", entitlementsInherit: "build/signed.plist"} : {identity: "-", entitlements: "build/unsigned.plist", entitlementsInherit: "build/unsigned.plist"})},
  dmg: {artifactName: "Workamigo.${ext}", title: "Workamigo", writeUpdateInfo: false},
  win: {icon: "icon/icon.ico", target: [{target: "nsis", arch: ["x64", "arm64"]}], verifyUpdateCodeSignature: !!azure, ...(azure ? {azureSignOptions: azure} : {})},
  nsis: {artifactName: "Workamigo-Setup.${ext}", oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, include: "build/installer.nsh", runAfterFinish: true},
};
