const statusList = document.getElementById("status-list");
const updateInfo = document.getElementById("update-info");
const refreshInterval = 1800000;
let lastUpdateTime = null;
let nextRefreshTime = null;
let hasAutoRefreshed = false;
let nextRetryTime = null;
let isFetchingStatus = false;

function toLocalTime(isoTime) {
    const d = new Date(isoTime);
    return d.getFullYear() + '-' +
        String(d.getMonth()+1).padStart(2,'0') + '-' +
        String(d.getDate()).padStart(2,'0') + ' ' +
        String(d.getHours()).padStart(2,'0') + ':' +
        String(d.getMinutes()).padStart(2,'0') + ':' +
        String(d.getSeconds()).padStart(2,'0');
}

async function fetchStatus() {
    if (isFetchingStatus) return;
    isFetchingStatus = true;

    try {
        const response = await fetch("/api/status");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();

        const previousUpdateTime = lastUpdateTime;
        lastUpdateTime = data.updateTime;

        if (lastUpdateTime !== previousUpdateTime) {
            hasAutoRefreshed = false;
            nextRetryTime = null;
        }

        if (data.statusName) {
            document.title = data.statusName;
            const pageTitle = document.getElementById('page-title');
            if (pageTitle) pageTitle.textContent = data.statusName;
            const monitorName = document.querySelector('.monitor-name');
            if (monitorName) monitorName.textContent = data.statusName;
        }

        if (data.statusLogo) {
            const favicon = document.getElementById('favicon');
            if (favicon) favicon.href = data.statusLogo;
        }

        const updateTimestamp = Date.parse(lastUpdateTime);
        nextRefreshTime = Number.isFinite(updateTimestamp) ? updateTimestamp + refreshInterval : Date.now() + refreshInterval;

        renderStatus(data.sites || []);
        updateCountdown();
    } catch (error) {
        statusList.innerHTML = '<div class="error">Failed to load status. Please try again later.</div>';
        updateInfo.textContent = "";
    } finally {
        isFetchingStatus = false;
    }
}

function renderStatus(sites) {
    statusList.innerHTML = "";
    sites.forEach(site => {
        const statusItem = document.createElement("div");
        statusItem.classList.add("status-item");

        const siteLogo = document.createElement("div");
        siteLogo.classList.add("site-logo");
        
        if (site.logo) {
            const logo = document.createElement("img");
            logo.src = site.logo;
            logo.alt = site.name;
            logo.onerror = function() {
                this.style.display = 'none';
                siteLogo.classList.add(site.isUp ? "up" : "down");
            };
            siteLogo.appendChild(logo);
        } else {
            siteLogo.classList.add(site.isUp ? "up" : "down");
        }

        const websiteName = document.createElement("a");
        websiteName.classList.add("website-name");
        websiteName.textContent = site.name;
        websiteName.href = site.url;
        websiteName.target = "_blank";

        const statusText = document.createElement("span");
        statusText.textContent = site.isUp ? "正常" : "异常";
        statusText.classList.add(site.isUp ? "up" : "down");
        statusText.style.marginRight = "10px";
        statusText.style.marginLeft = "10px";

        const statusBars = document.createElement('div');
        statusBars.classList.add('status-bars');
        const last50History = site.history.slice(-50);
        const last50RequestTimes = site.requestTimes ? site.requestTimes.slice(-50) : [];
        
        for (let i = 49; i >= 0; i--) {
            const bar = document.createElement('div');
            bar.classList.add('status-bar');
            if (last50History[49 - i] !== undefined) {
                bar.classList.add(last50History[49 - i] === 1 ? 'up' : 'down');
            }
            
            const requestTimeIndex = 49 - i;
            const requestTime = last50RequestTimes[requestTimeIndex];
            
            if (requestTime) {
                bar.addEventListener('mouseenter', function() {
                    const tooltip = document.createElement('div');
                    tooltip.style.position = 'fixed';
                    tooltip.style.backgroundColor = '#222';
                    tooltip.style.color = '#fff';
                    tooltip.style.padding = '8px 12px';
                    tooltip.style.borderRadius = '4px';
                    tooltip.style.fontSize = '13px';
                    tooltip.style.fontWeight = 'bold';
                    tooltip.style.zIndex = '10000';
                    tooltip.style.whiteSpace = 'nowrap';
                    tooltip.style.pointerEvents = 'none';
                    tooltip.style.border = '1px solid #555';
                    tooltip.textContent = toLocalTime(requestTime);
                    
                    const rect = bar.getBoundingClientRect();
                    tooltip.style.left = (rect.left + rect.width / 2 - 50) + 'px';
                    tooltip.style.top = (rect.top - 35) + 'px';
                    
                    document.body.appendChild(tooltip);
                    bar._tooltip = tooltip;
                });
                bar.addEventListener('mouseleave', function() {
                    if (bar._tooltip) {
                        bar._tooltip.remove();
                        delete bar._tooltip;
                    }
                });
            }
            statusBars.appendChild(bar);
        }
        const upCount = site.history.filter(status => status === 1).length;
        const overallPercentage = site.history.length > 0 ? ((upCount / site.history.length) * 100).toFixed(2) + "%" : "N/A";
        const percentageDisplay = document.createElement("div");
        percentageDisplay.classList.add("percentage-display");
        percentageDisplay.textContent = overallPercentage;

        statusItem.appendChild(siteLogo);
        statusItem.appendChild(websiteName);
        statusItem.appendChild(statusText);
        statusItem.appendChild(statusBars);
        statusItem.appendChild(percentageDisplay);
        statusList.appendChild(statusItem);
    });
}


function updateCountdown() {
    let text1 = '';
    let text2 = '';
    const updateTimestamp = Date.parse(lastUpdateTime);
    const now = Date.now();

    if (Number.isFinite(updateTimestamp)) {
        text1 = "更新时间: " + toLocalTime(lastUpdateTime);
        const timeLeft = Math.max(0, nextRefreshTime - now);

        if (timeLeft <= 0) {
            if (!hasAutoRefreshed || (nextRetryTime && now >= nextRetryTime)) {
                hasAutoRefreshed = true;
                nextRetryTime = now + 60000;
                fetchStatus();
            }
        }

        const minutes = Math.floor(timeLeft / 60000);
        const seconds = Math.floor((timeLeft % 60000) / 1000);
        text2 = "将于 " + minutes + ":" + seconds.toString().padStart(2, '0') + " 后刷新";
    } else {
        if (!hasAutoRefreshed || (nextRetryTime && now >= nextRetryTime)) {
            hasAutoRefreshed = true;
            nextRetryTime = now + 60000;
            fetchStatus();
        }

        text2 = "将于 --:-- 后刷新";
    }

    updateInfo.innerHTML = text1 + "<br>" + text2;
}


fetchStatus();
setInterval(updateCountdown, 1000);