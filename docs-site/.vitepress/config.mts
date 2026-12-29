import { defineConfig } from 'vitepress'

const BASE_PATH = process.env.DOCS_BASE_PATH || '/WebSpeak-client-for-TeamSpeak/'
const DEMO_SH_URL = 'https://shanghai.webspeak.online/'
const DEMO_HK_URL = 'https://webspeak.online/'
const REPO_URL = 'https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak'
const RELEASES_URL = `${REPO_URL}/releases/latest`

export default defineConfig({
  base: BASE_PATH,
  title: 'WebSpeak',
  description: '开源自托管 TeamSpeak 3 / 6 浏览器客户端与语音网关文档站',
  lastUpdated: true,
  cleanUrls: true,
  head: [
    ['link', { rel: 'icon', type: 'image/jpeg', href: `${BASE_PATH}logo.jpg` }],
    ['meta', { name: 'theme-color', content: '#0f766e' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'WebSpeak 文档中心 · Documentation' }],
    [
      'meta',
      {
        property: 'og:description',
        content: '打开浏览器，就能加入你的 TeamSpeak 3 / 6 语音频道。支持 WebRTC、AI 降噪、跨端屏幕共享、皮肤与功能插件。',
      },
    ],
    [
      'meta',
      {
        property: 'og:image',
        content: 'https://raw.githubusercontent.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/master/docs/assets/webspeak-banner.png',
      },
    ],
  ],

  markdown: {
    lineNumbers: true,
    config: (md) => {
      const defaultFence = md.renderer.rules.fence!
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        if (token.info.trim().toLowerCase() === 'mermaid') {
          const encoded = encodeURIComponent(token.content)
          return `<MermaidDiagram code="${encoded}" />`
        }
        return defaultFence(tokens, idx, options, env, self)
      }
    },
  },

  themeConfig: {
    logo: '/logo.jpg',
    siteTitle: 'WebSpeak',
    socialLinks: [
      { icon: 'github', link: REPO_URL },
    ],
    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
              modal: {
                noResultsText: '未找到相关文档',
                resetButtonTitle: '清除查询条件',
                footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' },
              },
            },
          },
          en: {
            translations: {
              button: { buttonText: 'Search docs', buttonAriaLabel: 'Search docs' },
              modal: {
                noResultsText: 'No matching results',
                resetButtonTitle: 'Clear query',
                footer: { selectText: 'select', navigateText: 'navigate', closeText: 'close' },
              },
            },
          },
        },
      },
    },
    editLink: {
      pattern: `${REPO_URL}/edit/master/docs-site/:path`,
      text: '在 GitHub 上改进此页',
    },
  },

  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      themeConfig: {
        nav: [
          { text: '快速部署', link: '/guide/getting-started', activeMatch: '/guide/' },
          { text: '配置与语音', link: '/config/administration', activeMatch: '/config/' },
          { text: '架构与扩展', link: '/extensions/architecture', activeMatch: '/extensions/' },
          { text: '常见问题', link: '/faq/', activeMatch: '/faq/' },
          {
            text: '在线体验',
            items: [
              { text: '上海演示节点 (shanghai.webspeak.online)', link: DEMO_SH_URL },
              { text: '香港演示节点 (webspeak.online)', link: DEMO_HK_URL },
              { text: '下载最新正式版', link: RELEASES_URL },
            ],
          },
        ],
        sidebar: {
          '/guide/': [
            {
              text: '部署与上手',
              items: [
                { text: '5 分钟快速上手', link: '/guide/getting-started' },
                { text: 'Docker Compose 与 HTTPS', link: '/guide/docker' },
                { text: '发布包、升级与源码开发', link: '/guide/release-and-source' },
                { text: '分布式中继模式', link: '/guide/relay' },
                { text: 'Android 预览版', link: '/guide/android' },
                { text: '更新日志', link: '/guide/changelog' },
              ],
            },
            {
              text: '下一步配置',
              items: [
                { text: '管理控制台与访问策略', link: '/config/administration' },
                { text: 'WebRTC 与 Cloudflare Tunnel', link: '/config/webrtc-and-tunnel' },
                { text: '常见问题速查', link: '/faq/' },
              ],
            },
          ],
          '/config/': [
            {
              text: '配置与核心能力',
              items: [
                { text: '管理控制台与 TS 管理', link: '/config/administration' },
                { text: 'WebRTC、Tunnel 与 TURN', link: '/config/webrtc-and-tunnel' },
                { text: '跨端屏幕共享与互助/SFU', link: '/config/screen-sharing' },
                { text: 'AI 降噪、AGC、后台通话与重连', link: '/config/audio-and-calls' },
                { text: '兼容性、端口矩阵与限制', link: '/config/compatibility' },
              ],
            },
          ],
          '/extensions/': [
            {
              text: '架构与扩展生态',
              items: [
                { text: '系统架构与数据流', link: '/extensions/architecture' },
                { text: '皮肤系统与 .wskin 开发', link: '/extensions/skins' },
                { text: '功能插件与 .wplugin 开发', link: '/extensions/plugins' },
                { text: '生态目录与相关项目', link: '/extensions/ecosystem' },
              ],
            },
          ],
          '/faq/': [
            {
              text: '故障排查',
              items: [
                { text: '常见问题速查手册', link: '/faq/' },
                { text: 'WebRTC 与 Tunnel 排障', link: '/config/webrtc-and-tunnel' },
                { text: '兼容性与系统要求', link: '/config/compatibility' },
              ],
            },
          ],
        },
        outline: { label: '本页目录', level: [2, 3] },
        docFooter: { prev: '上一页', next: '下一页' },
        lastUpdated: { text: '最后更新于' },
        darkModeSwitchLabel: '主题切换',
        sidebarMenuLabel: '目录菜单',
        returnToTopLabel: '返回顶部',
        footer: {
          message: '基于 AGPL-3.0-only 协议开源发布 · 文档站使用 VitePress 构建',
          copyright: 'Copyright © WebSpeak Contributors',
        },
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      description: 'Open-source self-hosted TeamSpeak 3 & 6 browser client and voice gateway documentation',
      themeConfig: {
        nav: [
          { text: 'Deploy', link: '/en/guide/getting-started', activeMatch: '/en/guide/' },
          { text: 'Config & Voice', link: '/en/config/administration', activeMatch: '/en/config/' },
          { text: 'Architecture & Extensions', link: '/en/extensions/architecture', activeMatch: '/en/extensions/' },
          { text: 'FAQ', link: '/en/faq/', activeMatch: '/en/faq/' },
          {
            text: 'Live Demo',
            items: [
              { text: 'Shanghai Node (shanghai.webspeak.online)', link: DEMO_SH_URL },
              { text: 'Hong Kong Node (webspeak.online)', link: DEMO_HK_URL },
              { text: 'Download Latest Release', link: RELEASES_URL },
            ],
          },
        ],
        sidebar: {
          '/en/guide/': [
            {
              text: 'Deployment & Guides',
              items: [
                { text: '5-Minute Quick Start', link: '/en/guide/getting-started' },
                { text: 'Docker Compose & HTTPS', link: '/en/guide/docker' },
                { text: 'Release Packages & Source', link: '/en/guide/release-and-source' },
                { text: 'Distributed Relay Mode', link: '/en/guide/relay' },
                { text: 'Android Preview', link: '/en/guide/android' },
                { text: 'Changelog', link: '/en/guide/changelog' },
              ],
            },
            {
              text: 'Next Steps',
              items: [
                { text: 'Administration & Access Policy', link: '/en/config/administration' },
                { text: 'WebRTC & Cloudflare Tunnel', link: '/en/config/webrtc-and-tunnel' },
                { text: 'FAQ & Troubleshooting', link: '/en/faq/' },
              ],
            },
          ],
          '/en/config/': [
            {
              text: 'Configuration & Capabilities',
              items: [
                { text: 'Administration & TS Management', link: '/en/config/administration' },
                { text: 'WebRTC, Tunnel & TURN', link: '/en/config/webrtc-and-tunnel' },
                { text: 'Screen Sharing, Relay & SFU', link: '/en/config/screen-sharing' },
                { text: 'Denoising, AGC, Background & Reconnect', link: '/en/config/audio-and-calls' },
                { text: 'Compatibility, Ports & Limits', link: '/en/config/compatibility' },
              ],
            },
          ],
          '/en/extensions/': [
            {
              text: 'Architecture & Extensions',
              items: [
                { text: 'System Architecture', link: '/en/extensions/architecture' },
                { text: 'Skins & .wskin Development', link: '/en/extensions/skins' },
                { text: 'Functional Plugins (.wplugin)', link: '/en/extensions/plugins' },
                { text: 'Ecosystem & Related Projects', link: '/en/extensions/ecosystem' },
              ],
            },
          ],
          '/en/faq/': [
            {
              text: 'Troubleshooting',
              items: [
                { text: 'FAQ & Troubleshooting', link: '/en/faq/' },
                { text: 'WebRTC & Tunnel Diagnostics', link: '/en/config/webrtc-and-tunnel' },
                { text: 'Compatibility & Requirements', link: '/en/config/compatibility' },
              ],
            },
          ],
        },
        editLink: {
          pattern: `${REPO_URL}/edit/master/docs-site/:path`,
          text: 'Edit this page on GitHub',
        },
        outline: { label: 'On this page', level: [2, 3] },
        footer: {
          message: 'Released under AGPL-3.0-only · Powered by VitePress',
          copyright: 'Copyright © WebSpeak Contributors',
        },
      },
    },
  },
})
