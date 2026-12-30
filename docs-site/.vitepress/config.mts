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
    [
      'meta',
      {
        property: 'og:image',
        content: 'https://raw.githubusercontent.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/master/docs/assets/webspeak-banner.png',
      },
    ],
  ],

  transformHead({ pageData, siteData }) {
    const title = pageData.title || siteData.title
    return [
      ['meta', { property: 'og:title', content: title.includes('WebSpeak') ? title : title + ' · WebSpeak' }],
      ['meta', { property: 'og:description', content: pageData.description || siteData.description }],
    ]
  },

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
          de: {
            translations: {
              button: { buttonText: 'Dokumentation durchsuchen', buttonAriaLabel: 'Dokumentation durchsuchen' },
              modal: {
                noResultsText: 'Keine Ergebnisse gefunden',
                resetButtonTitle: 'Suche zurücksetzen',
                footer: { selectText: 'auswählen', navigateText: 'navigieren', closeText: 'schließen' },
              },
            },
          },
          ru: {
            translations: {
              button: { buttonText: 'Поиск по документации', buttonAriaLabel: 'Поиск по документации' },
              modal: {
                noResultsText: 'Ничего не найдено',
                resetButtonTitle: 'Сбросить запрос',
                footer: { selectText: 'выбрать', navigateText: 'перейти', closeText: 'закрыть' },
              },
            },
          },
          ja: {
            translations: {
              button: { buttonText: 'ドキュメントを検索', buttonAriaLabel: 'ドキュメントを検索' },
              modal: {
                noResultsText: '一致する結果が見つかりませんでした',
                resetButtonTitle: '検索条件をクリア',
                footer: { selectText: '選択', navigateText: '移動', closeText: '閉じる' },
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
          {
            text: '开始使用',
            activeMatch: '/guide/',
            items: [
              { text: '第一次加入语音频道', link: '/guide/join-a-call' },
              { text: '部署 WebSpeak', link: '/guide/getting-started' },
            ],
          },
          { text: '配置与语音', link: '/config/administration', activeMatch: '/config/' },
          { text: '架构与扩展', link: '/extensions/architecture', activeMatch: '/extensions/' },
          { text: '深度参考', link: '/reference/cloudflare-tunnel-voice', activeMatch: '/reference/' },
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
                { text: '第一次加入语音频道', link: '/guide/join-a-call' },
                { text: '部署 WebSpeak', link: '/guide/getting-started' },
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
            {
              text: '深度工程参考',
              items: [
                { text: 'Tunnel 与 coturn 验收回滚', link: '/reference/cloudflare-tunnel-voice' },
                { text: '心跳、宽限与重连规格', link: '/reference/heartbeat-and-reconnect' },
                { text: '降噪与 AGC 完整规格', link: '/reference/microphone-processing' },
                { text: '后台与锁屏通话说明', link: '/reference/background-calls' },
              ],
            },
          ],
          '/extensions/': [
            {
              text: '架构与扩展生态',
              items: [
                { text: '系统架构与数据流', link: '/extensions/architecture' },
                { text: '皮肤系统与 .wskin 概览', link: '/extensions/skins' },
                { text: '功能插件与 .wplugin 概览', link: '/extensions/plugins' },
                { text: '生态目录与相关项目', link: '/extensions/ecosystem' },
              ],
            },
            {
              text: '完整开发规格',
              items: [
                { text: '皮肤系统完整开发规格', link: '/reference/skin-development' },
                { text: '功能插件完整开发规格', link: '/reference/plugin-development' },
              ],
            },
          ],
          '/reference/': [
            {
              text: '网络与语音工程参考',
              items: [
                { text: 'Cloudflare Tunnel 与 coturn 完整参考', link: '/reference/cloudflare-tunnel-voice' },
                { text: '心跳、宽限期与重连规格', link: '/reference/heartbeat-and-reconnect' },
                { text: '麦克风降噪与 AGC 规格', link: '/reference/microphone-processing' },
                { text: '后台与锁屏通话说明', link: '/reference/background-calls' },
              ],
            },
            {
              text: '扩展开发者规格',
              items: [
                { text: '皮肤系统（.wskin）完整规格', link: '/reference/skin-development' },
                { text: '功能插件（.wplugin）完整规格', link: '/reference/plugin-development' },
              ],
            },
          ],
          '/faq/': [
            {
              text: '故障排查',
              items: [
                { text: '常见问题速查手册', link: '/faq/' },
                { text: 'WebRTC 与 Tunnel 排障', link: '/config/webrtc-and-tunnel' },
                { text: 'Tunnel 验收与回滚参考', link: '/reference/cloudflare-tunnel-voice' },
                { text: '心跳与重连关闭码', link: '/reference/heartbeat-and-reconnect' },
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
          {
            text: 'Start',
            activeMatch: '/en/guide/',
            items: [
              { text: 'Join a voice channel', link: '/en/guide/join-a-call' },
              { text: 'Host WebSpeak', link: '/en/guide/getting-started' },
            ],
          },
          { text: 'Config & Voice', link: '/en/config/administration', activeMatch: '/en/config/' },
          { text: 'Extensions', link: '/en/extensions/architecture', activeMatch: '/en/extensions/' },
          { text: 'Reference', link: '/en/reference/cloudflare-tunnel-voice', activeMatch: '/en/reference/' },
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
                { text: 'Join a voice channel', link: '/en/guide/join-a-call' },
                { text: 'Host WebSpeak', link: '/en/guide/getting-started' },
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
            {
              text: 'Deep Engineering Reference',
              items: [
                { text: 'Tunnel & coturn Rollout/Rollback', link: '/en/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeats & Reconnection Spec', link: '/en/reference/heartbeat-and-reconnect' },
                { text: 'Denoising & AGC Spec', link: '/en/reference/microphone-processing' },
                { text: 'Background & Lock-Screen Calls', link: '/en/reference/background-calls' },
              ],
            },
          ],
          '/en/extensions/': [
            {
              text: 'Architecture & Extensions',
              items: [
                { text: 'System Architecture', link: '/en/extensions/architecture' },
                { text: 'Skins (.wskin) Overview', link: '/en/extensions/skins' },
                { text: 'Functional Plugins (.wplugin)', link: '/en/extensions/plugins' },
                { text: 'Ecosystem & Related Projects', link: '/en/extensions/ecosystem' },
              ],
            },
            {
              text: 'Complete Developer Specs',
              items: [
                { text: 'Skin Development Full Reference', link: '/en/reference/skin-development' },
                { text: 'Plugin Development Full Reference', link: '/en/reference/plugin-development' },
              ],
            },
          ],
          '/en/reference/': [
            {
              text: 'Networking & Audio Engineering',
              items: [
                { text: 'Cloudflare Tunnel & coturn Reference', link: '/en/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeats, Grace & Reconnection', link: '/en/reference/heartbeat-and-reconnect' },
                { text: 'Microphone Denoising & AGC Spec', link: '/en/reference/microphone-processing' },
                { text: 'Background & Lock-Screen Calls', link: '/en/reference/background-calls' },
              ],
            },
            {
              text: 'Extension Developer Specs',
              items: [
                { text: 'Skin System (.wskin) Reference', link: '/en/reference/skin-development' },
                { text: 'Functional Plugins (.wplugin) Reference', link: '/en/reference/plugin-development' },
              ],
            },
          ],
          '/en/faq/': [
            {
              text: 'Troubleshooting',
              items: [
                { text: 'FAQ & Troubleshooting', link: '/en/faq/' },
                { text: 'WebRTC & Tunnel Diagnostics', link: '/en/config/webrtc-and-tunnel' },
                { text: 'Tunnel Verification & Rollback', link: '/en/reference/cloudflare-tunnel-voice' },
                { text: 'Close Codes & Heartbeats', link: '/en/reference/heartbeat-and-reconnect' },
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
    de: {
      label: 'Deutsch',
      lang: 'de-DE',
      link: '/de/',
      description: 'Dokumentation für WebSpeak — selbst gehosteter TeamSpeak 3 & 6 Browserclient und Sprach-Gateway',
      themeConfig: {
        nav: [
          {
            text: 'Einstieg',
            activeMatch: '/de/guide/',
            items: [
              { text: 'Sprachkanal beitreten', link: '/de/guide/join-a-call' },
              { text: 'WebSpeak installieren', link: '/de/guide/getting-started' },
            ],
          },
          { text: 'Konfiguration', link: '/de/config/administration', activeMatch: '/de/config/' },
          { text: 'Erweiterungen', link: '/de/extensions/architecture', activeMatch: '/de/extensions/' },
          { text: 'Referenz', link: '/de/reference/cloudflare-tunnel-voice', activeMatch: '/de/reference/' },
          { text: 'FAQ', link: '/de/faq/', activeMatch: '/de/faq/' },
          {
            text: 'Live-Demo',
            items: [
              { text: 'Shanghai (shanghai.webspeak.online)', link: DEMO_SH_URL },
              { text: 'Hongkong (webspeak.online)', link: DEMO_HK_URL },
              { text: 'Neueste Version', link: RELEASES_URL },
            ],
          },
        ],
        sidebar: {
          '/de/guide/': [
            {
              text: 'Bereitstellung & Einstieg',
              items: [
                { text: 'Sprachkanal beitreten', link: '/de/guide/join-a-call' },
                { text: 'WebSpeak installieren', link: '/de/guide/getting-started' },
                { text: 'Docker Compose & HTTPS', link: '/de/guide/docker' },
                { text: 'Release-Pakete & Quellcode', link: '/de/guide/release-and-source' },
                { text: 'Verteilter Relay-Modus', link: '/de/guide/relay' },
                { text: 'Android-Vorschau', link: '/de/guide/android' },
                { text: 'Änderungsprotokoll', link: '/de/guide/changelog' },
              ],
            },
            {
              text: 'Nächste Schritte',
              items: [
                { text: 'Verwaltung & Zugriffsrichtlinien', link: '/de/config/administration' },
                { text: 'WebRTC & Cloudflare Tunnel', link: '/de/config/webrtc-and-tunnel' },
                { text: 'FAQ & Problemlösung', link: '/de/faq/' },
              ],
            },
          ],
          '/de/config/': [
            {
              text: 'Konfiguration & Funktionen',
              items: [
                { text: 'Verwaltung & TS-Admin', link: '/de/config/administration' },
                { text: 'WebRTC, Tunnel & TURN', link: '/de/config/webrtc-and-tunnel' },
                { text: 'Bildschirmfreigabe, Relay & SFU', link: '/de/config/screen-sharing' },
                { text: 'Rauschunterdrückung, AGC & Reconnect', link: '/de/config/audio-and-calls' },
                { text: 'Kompatibilität, Ports & Grenzen', link: '/de/config/compatibility' },
              ],
            },
            {
              text: 'Technische Referenz',
              items: [
                { text: 'Tunnel & coturn Referenz', link: '/de/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeat & Reconnect-Spezifikation', link: '/de/reference/heartbeat-and-reconnect' },
                { text: 'Mikrofon-Denoise & AGC', link: '/de/reference/microphone-processing' },
                { text: 'Hintergrund- & Sperrbildschirm-Anrufe', link: '/de/reference/background-calls' },
              ],
            },
          ],
          '/de/extensions/': [
            {
              text: 'Architektur & Erweiterungen',
              items: [
                { text: 'Systemarchitektur', link: '/de/extensions/architecture' },
                { text: 'Skins (.wskin) Übersicht', link: '/de/extensions/skins' },
                { text: 'Funktions-Plugins (.wplugin)', link: '/de/extensions/plugins' },
                { text: 'Ökosystem & Mitwirkende', link: '/de/extensions/ecosystem' },
              ],
            },
            {
              text: 'Entwickler-Spezifikationen',
              items: [
                { text: 'Skin-Entwicklung (Vollreferenz)', link: '/de/reference/skin-development' },
                { text: 'Plugin-Entwicklung (Vollreferenz)', link: '/de/reference/plugin-development' },
              ],
            },
          ],
          '/de/reference/': [
            {
              text: 'Netzwerk- & Audio-Referenz',
              items: [
                { text: 'Cloudflare Tunnel & coturn', link: '/de/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeat, Kulanz & Reconnect', link: '/de/reference/heartbeat-and-reconnect' },
                { text: 'Mikrofon-Denoise & AGC', link: '/de/reference/microphone-processing' },
                { text: 'Hintergrund- & Sperrbildschirm-Anrufe', link: '/de/reference/background-calls' },
              ],
            },
            {
              text: 'Erweiterungs-Spezifikationen',
              items: [
                { text: 'Skin-System (.wskin) Referenz', link: '/de/reference/skin-development' },
                { text: 'Funktions-Plugins (.wplugin) Referenz', link: '/de/reference/plugin-development' },
              ],
            },
          ],
          '/de/faq/': [
            {
              text: 'Problemlösung',
              items: [
                { text: 'FAQ & Fehlerbehebung', link: '/de/faq/' },
                { text: 'WebRTC & Tunnel Diagnose', link: '/de/config/webrtc-and-tunnel' },
                { text: 'Tunnel Prüfung & Rollback', link: '/de/reference/cloudflare-tunnel-voice' },
                { text: 'Close-Codes & Heartbeats', link: '/de/reference/heartbeat-and-reconnect' },
              ],
            },
          ],
        },
        editLink: {
          pattern: `${REPO_URL}/edit/master/docs-site/:path`,
          text: 'Diese Seite auf GitHub bearbeiten',
        },
        outline: { label: 'Auf dieser Seite', level: [2, 3] },
        docFooter: { prev: 'Vorherige Seite', next: 'Nächste Seite' },
        lastUpdated: { text: 'Zuletzt aktualisiert' },
        darkModeSwitchLabel: 'Darstellung',
        sidebarMenuLabel: 'Menü',
        returnToTopLabel: 'Nach oben',
        footer: {
          message: 'Veröffentlicht unter AGPL-3.0-only · Erstellt mit VitePress',
          copyright: 'Copyright © WebSpeak Contributors',
        },
      },
    },
    ru: {
      label: 'Русский',
      lang: 'ru-RU',
      link: '/ru/',
      description: 'Документация WebSpeak — самостоятельный веб-клиент и голосовой шлюз для TeamSpeak 3 и 6',
      themeConfig: {
        nav: [
          {
            text: 'Начало',
            activeMatch: '/ru/guide/',
            items: [
              { text: 'Вход в голосовой канал', link: '/ru/guide/join-a-call' },
              { text: 'Установка WebSpeak', link: '/ru/guide/getting-started' },
            ],
          },
          { text: 'Настройки', link: '/ru/config/administration', activeMatch: '/ru/config/' },
          { text: 'Расширения', link: '/ru/extensions/architecture', activeMatch: '/ru/extensions/' },
          { text: 'Справочник', link: '/ru/reference/cloudflare-tunnel-voice', activeMatch: '/ru/reference/' },
          { text: 'FAQ', link: '/ru/faq/', activeMatch: '/ru/faq/' },
          {
            text: 'Онлайн-демо',
            items: [
              { text: 'Шанхай (shanghai.webspeak.online)', link: DEMO_SH_URL },
              { text: 'Гонконг (webspeak.online)', link: DEMO_HK_URL },
              { text: 'Последний релиз', link: RELEASES_URL },
            ],
          },
        ],
        sidebar: {
          '/ru/guide/': [
            {
              text: 'Развёртывание и старт',
              items: [
                { text: 'Вход в голосовой канал', link: '/ru/guide/join-a-call' },
                { text: 'Установка WebSpeak', link: '/ru/guide/getting-started' },
                { text: 'Docker Compose и HTTPS', link: '/ru/guide/docker' },
                { text: 'Релизные пакеты и исходники', link: '/ru/guide/release-and-source' },
                { text: 'Распределённый режим ретранслятора', link: '/ru/guide/relay' },
                { text: 'Android (предпросмотр)', link: '/ru/guide/android' },
                { text: 'История версий', link: '/ru/guide/changelog' },
              ],
            },
            {
              text: 'Следующие шаги',
              items: [
                { text: 'Администрирование и доступ', link: '/ru/config/administration' },
                { text: 'WebRTC и Cloudflare Tunnel', link: '/ru/config/webrtc-and-tunnel' },
                { text: 'Частые вопросы (FAQ)', link: '/ru/faq/' },
              ],
            },
          ],
          '/ru/config/': [
            {
              text: 'Настройка и возможности',
              items: [
                { text: 'Панель администратора и TS Admin', link: '/ru/config/administration' },
                { text: 'WebRTC, Tunnel и TURN', link: '/ru/config/webrtc-and-tunnel' },
                { text: 'Демонстрация экрана, ретрансляция и SFU', link: '/ru/config/screen-sharing' },
                { text: 'Шумоподавление, AGC, фон и переподключение', link: '/ru/config/audio-and-calls' },
                { text: 'Совместимость, порты и ограничения', link: '/ru/config/compatibility' },
              ],
            },
            {
              text: 'Технический справочник',
              items: [
                { text: 'Tunnel и coturn: проверка и откат', link: '/ru/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeat и переподключение', link: '/ru/reference/heartbeat-and-reconnect' },
                { text: 'Шумоподавление и AGC (спецификация)', link: '/ru/reference/microphone-processing' },
                { text: 'Фоновые звонки и блокировка экрана', link: '/ru/reference/background-calls' },
              ],
            },
          ],
          '/ru/extensions/': [
            {
              text: 'Архитектура и расширения',
              items: [
                { text: 'Архитектура системы', link: '/ru/extensions/architecture' },
                { text: 'Скины (.wskin)', link: '/ru/extensions/skins' },
                { text: 'Функциональные плагины (.wplugin)', link: '/ru/extensions/plugins' },
                { text: 'Экосистема и участники', link: '/ru/extensions/ecosystem' },
              ],
            },
            {
              text: 'Полные спецификации',
              items: [
                { text: 'Разработка скинов (полный справочник)', link: '/ru/reference/skin-development' },
                { text: 'Разработка плагинов (полный справочник)', link: '/ru/reference/plugin-development' },
              ],
            },
          ],
          '/ru/reference/': [
            {
              text: 'Сеть и аудио',
              items: [
                { text: 'Cloudflare Tunnel и coturn', link: '/ru/reference/cloudflare-tunnel-voice' },
                { text: 'Heartbeat, льготный период и реконнект', link: '/ru/reference/heartbeat-and-reconnect' },
                { text: 'Шумоподавление микрофона и AGC', link: '/ru/reference/microphone-processing' },
                { text: 'Фоновые звонки и экран блокировки', link: '/ru/reference/background-calls' },
              ],
            },
            {
              text: 'Разработка расширений',
              items: [
                { text: 'Справочник скинов (.wskin)', link: '/ru/reference/skin-development' },
                { text: 'Справочник плагинов (.wplugin)', link: '/ru/reference/plugin-development' },
              ],
            },
          ],
          '/ru/faq/': [
            {
              text: 'Решение проблем',
              items: [
                { text: 'Частые вопросы и диагностика', link: '/ru/faq/' },
                { text: 'Диагностика WebRTC и Tunnel', link: '/ru/config/webrtc-and-tunnel' },
                { text: 'Проверка и откат Tunnel', link: '/ru/reference/cloudflare-tunnel-voice' },
                { text: 'Коды закрытия и Heartbeat', link: '/ru/reference/heartbeat-and-reconnect' },
              ],
            },
          ],
        },
        editLink: {
          pattern: `${REPO_URL}/edit/master/docs-site/:path`,
          text: 'Редактировать эту страницу на GitHub',
        },
        outline: { label: 'Содержание', level: [2, 3] },
        docFooter: { prev: 'Назад', next: 'Далее' },
        lastUpdated: { text: 'Обновлено' },
        darkModeSwitchLabel: 'Тема',
        sidebarMenuLabel: 'Меню',
        returnToTopLabel: 'Наверх',
        footer: {
          message: 'Лицензия AGPL-3.0-only · Собрано на VitePress',
          copyright: 'Copyright © WebSpeak Contributors',
        },
      },
    },
    ja: {
      label: '日本語',
      lang: 'ja-JP',
      link: '/ja/',
      description: 'WebSpeak ドキュメント — セルフホスト型 TeamSpeak 3 / 6 ブラウザークライアント & 音声ゲートウェイ',
      themeConfig: {
        nav: [
          {
            text: 'はじめに',
            activeMatch: '/ja/guide/',
            items: [
              { text: '音声チャンネルに参加', link: '/ja/guide/join-a-call' },
              { text: 'WebSpeak の導入', link: '/ja/guide/getting-started' },
            ],
          },
          { text: '設定と音声', link: '/ja/config/administration', activeMatch: '/ja/config/' },
          { text: '構成と拡張', link: '/ja/extensions/architecture', activeMatch: '/ja/extensions/' },
          { text: 'リファレンス', link: '/ja/reference/cloudflare-tunnel-voice', activeMatch: '/ja/reference/' },
          { text: 'FAQ', link: '/ja/faq/', activeMatch: '/ja/faq/' },
          {
            text: 'オンラインデモ',
            items: [
              { text: '上海ノード (shanghai.webspeak.online)', link: DEMO_SH_URL },
              { text: '香港ノード (webspeak.online)', link: DEMO_HK_URL },
              { text: '最新リリースをダウンロード', link: RELEASES_URL },
            ],
          },
        ],
        sidebar: {
          '/ja/guide/': [
            {
              text: '導入とクイックスタート',
              items: [
                { text: '音声チャンネルに参加', link: '/ja/guide/join-a-call' },
                { text: 'WebSpeak の導入', link: '/ja/guide/getting-started' },
                { text: 'Docker Compose と HTTPS', link: '/ja/guide/docker' },
                { text: 'リリース版・更新・ソースビルド', link: '/ja/guide/release-and-source' },
                { text: '分散リレーモード', link: '/ja/guide/relay' },
                { text: 'Android プレビュー', link: '/ja/guide/android' },
                { text: '更新履歴', link: '/ja/guide/changelog' },
              ],
            },
            {
              text: '次のステップ',
              items: [
                { text: '管理コンソールとアクセス制御', link: '/ja/config/administration' },
                { text: 'WebRTC と Cloudflare Tunnel', link: '/ja/config/webrtc-and-tunnel' },
                { text: 'よくある質問（FAQ）', link: '/ja/faq/' },
              ],
            },
          ],
          '/ja/config/': [
            {
              text: '設定と主要機能',
              items: [
                { text: '管理コンソールと TS 管理', link: '/ja/config/administration' },
                { text: 'WebRTC・Tunnel・TURN', link: '/ja/config/webrtc-and-tunnel' },
                { text: '画面共有・視聴者リレー・SFU', link: '/ja/config/screen-sharing' },
                { text: 'ノイズ抑制・AGC・バックグラウンド通話', link: '/ja/config/audio-and-calls' },
                { text: '互換性・ポート一覧・制限事項', link: '/ja/config/compatibility' },
              ],
            },
            {
              text: '詳細技術リファレンス',
              items: [
                { text: 'Tunnel と coturn 検証・ロールバック', link: '/ja/reference/cloudflare-tunnel-voice' },
                { text: 'ハートビートと再接続仕様', link: '/ja/reference/heartbeat-and-reconnect' },
                { text: 'マイクノイズ抑制と AGC 仕様', link: '/ja/reference/microphone-processing' },
                { text: 'バックグラウンド / ロック画面通話', link: '/ja/reference/background-calls' },
              ],
            },
          ],
          '/ja/extensions/': [
            {
              text: 'アーキテクチャと拡張機能',
              items: [
                { text: 'システムアーキテクチャ', link: '/ja/extensions/architecture' },
                { text: 'スキン (.wskin) 概要', link: '/ja/extensions/skins' },
                { text: '機能プラグイン (.wplugin)', link: '/ja/extensions/plugins' },
                { text: 'エコシステムとコントリビューター', link: '/ja/extensions/ecosystem' },
              ],
            },
            {
              text: '開発者向け完全仕様',
              items: [
                { text: 'スキン開発リファレンス', link: '/ja/reference/skin-development' },
                { text: 'プラグイン開発リファレンス', link: '/ja/reference/plugin-development' },
              ],
            },
          ],
          '/ja/reference/': [
            {
              text: 'ネットワーク・音声技術仕様',
              items: [
                { text: 'Cloudflare Tunnel & coturn リファレンス', link: '/ja/reference/cloudflare-tunnel-voice' },
                { text: 'ハートビート・猶予期間・再接続仕様', link: '/ja/reference/heartbeat-and-reconnect' },
                { text: 'マイクノイズ抑制・AGC 技術仕様', link: '/ja/reference/microphone-processing' },
                { text: 'バックグラウンド / ロック画面通話仕様', link: '/ja/reference/background-calls' },
              ],
            },
            {
              text: '拡張機能開発リファレンス',
              items: [
                { text: 'スキンシステム (.wskin) 完全仕様', link: '/ja/reference/skin-development' },
                { text: '機能プラグイン (.wplugin) 完全仕様', link: '/ja/reference/plugin-development' },
              ],
            },
          ],
          '/ja/faq/': [
            {
              text: 'トラブルシューティング',
              items: [
                { text: 'よくある質問と対処法', link: '/ja/faq/' },
                { text: 'WebRTC と Tunnel の診断', link: '/ja/config/webrtc-and-tunnel' },
                { text: 'Tunnel 検証とロールバック', link: '/ja/reference/cloudflare-tunnel-voice' },
                { text: 'クローズコードと再接続仕様', link: '/ja/reference/heartbeat-and-reconnect' },
              ],
            },
          ],
        },
        editLink: {
          pattern: `${REPO_URL}/edit/master/docs-site/:path`,
          text: 'GitHub でこのページを編集',
        },
        outline: { label: '目次', level: [2, 3] },
        docFooter: { prev: '前のページ', next: '次のページ' },
        lastUpdated: { text: '最終更新' },
        darkModeSwitchLabel: '外観テーマ',
        sidebarMenuLabel: 'メニュー',
        returnToTopLabel: 'トップに戻る',
        footer: {
          message: 'AGPL-3.0-only ライセンスで公開 · VitePress で構築',
          copyright: 'Copyright © WebSpeak Contributors',
        },
      },
    },
  },
})
