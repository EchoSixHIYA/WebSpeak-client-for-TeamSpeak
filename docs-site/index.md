---
layout: home
markdownStyles: false
title: WebSpeak 文档
titleTemplate: false
description: 用已有的 TeamSpeak 3 或 6 服务器，和朋友语音、聊天、共享屏幕。访客打开链接就能加入，无需安装桌面客户端。
home:
  label: WebSpeak 文档
  heading: 在浏览器里加入
  accent: TeamSpeak
  summary: 用已有的 TeamSpeak 3 或 6 服务器，和朋友语音、聊天、共享屏幕。访客打开链接就能加入，无需安装桌面客户端。
  try: 在线体验
  shanghai: 上海
  hongKong: 香港
  enlarge: 查看原图
  actions:
    - text: 第一次加入
      link: /guide/join-a-call
    - text: 部署 WebSpeak
      link: /guide/getting-started
  previews:
    - text: 日间模式Pro
      src: /screenshots/webspeak-zh.png
      alt: WebSpeak · 日间模式Pro
    - text: 音频设置
      src: /screenshots/webspeak-zh-audio.png
      alt: WebSpeak · 音频设置
    - text: 夜间模式Pro
      src: /screenshots/webspeak-zh-night.png
      alt: WebSpeak · 夜间模式Pro
    - text: Discord Voice
      src: /screenshots/skin-discord.png
      alt: WebSpeak · Discord Voice
  topics:
    - title: 使用 WebSpeak
      items:
        - text: 通过链接加入频道
          link: /guide/join-a-call
        - text: 调试麦克风与降噪
          link: /config/audio-and-calls
        - text: 共享画面和声音
          link: /config/screen-sharing
        - text: 选择皮肤与使用应用
          link: /extensions/skins
        - text: 连接与声音排障
          link: /faq/
    - title: 部署与管理
      items:
        - text: Docker Compose 与 HTTPS
          link: /guide/docker
        - text: Windows 与 Linux 发布包
          link: /guide/release-and-source
        - text: 服务器地址与访问策略
          link: /config/administration
        - text: WebRTC、Tunnel 与 TURN
          link: /config/webrtc-and-tunnel
    - title: 开发与扩展
      items:
        - text: 网关与音频链路
          link: /extensions/architecture
        - text: 制作 .wskin 皮肤
          link: /reference/skin-development
        - text: 开发 .wplugin 插件
          link: /reference/plugin-development
        - text: 社区项目与工具
          link: /extensions/ecosystem
  resources:
    - text: 更新日志
      link: /guide/changelog
    - text: 下载正式版
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest
    - text: Android 预览
      link: /guide/android
    - text: 反馈问题
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues
---

<DocsHome />
