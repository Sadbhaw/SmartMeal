const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const { isIPv4 } = require("node:net");
const fs = require("node:fs/promises");
const path = require("node:path");

// Only the academic preview may contact one explicitly configured private LAN host over HTTP.
module.exports = function withDemoNetwork(config) {
  if (process.env.SMARTMEAL_DEMO_HTTP !== "1") return config;
  const origin = process.env.EXPO_PUBLIC_API_URL;
  if (!origin) throw new Error("Set EXPO_PUBLIC_API_URL for the preview build.");
  const url = new URL(origin);
  const host = url.hostname;
  if (origin !== url.origin || url.protocol !== "http:" || !isIPv4(host) ||
      !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
    throw new Error("Preview requires an HTTP origin on a private IPv4 LAN without a trailing slash.");
  }
  config = withAndroidManifest(config, mod => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    app.$["android:networkSecurityConfig"] = "@xml/smartmeal_demo_network";
    return mod;
  });
  return withDangerousMod(config, ["android", async mod => {
    const dir = path.join(mod.modRequest.platformProjectRoot, "app/src/main/res/xml");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "smartmeal_demo_network.xml"), `<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">${host}</domain>
  </domain-config>
</network-security-config>
`);
    return mod;
  }]);
};
