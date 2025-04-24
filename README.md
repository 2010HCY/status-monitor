# Status监控页面

先上效果图

<img src="./images/效果图.png" style="zoom:80%;" />

支持功能：

1. 使用Cron定时器每隔半小时自动请求目标站点，获取运行状态

使用 KV 储存监测结果；Workers Cache 会在边缘缓存状态 API 响应，减少调用 Worker 的次数。

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/2010HCY/status-monitor)

部署很简单，点击上方的一键部署，部署好后去 Workers 设置里修改变量，配置需要监测的站点地址、logo 和名称。

```
[vars]

[vars.SITE_1]
name = "博客主站"
url = "https://hcyhub.com"
logo = "/medias/Hlogo徽章.svg"
```