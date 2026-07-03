// Popup UI Controller
class PopupController {
  constructor() {
    this.settings = null;
    this.currentTab = null;
    this.init();
  }

  async init() {
    await this.loadSettings();
    await this.getCurrentTab();
    this.setupEventListeners();
    this.updateUI();
    this.loadStats();
  }

  async loadSettings() {
    const result = await chrome.storage.sync.get({
      enabled: false,
      personLimit: 1,
      protectionMode: 'blur',
      soundAlert: false,
      showNotification: false,
      logActivity: true,
      pausedSites: []
    });
    this.settings = result;
  }

  async getCurrentTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    this.currentTab = tab;

    if (tab && tab.url) {
      const url = new URL(tab.url);
      const domain = url.hostname;
      document.getElementById('currentSite').textContent = domain;

      // Check if site is paused
      const isPaused = this.settings.pausedSites.includes(domain);
      this.updatePauseButton(isPaused);
    }
  }

  setupEventListeners() {
    // Main toggle
    const mainToggle = document.getElementById('mainToggle');
    mainToggle.checked = this.settings.enabled;
    mainToggle.addEventListener('change', (e) => this.handleMainToggle(e.target.checked));

    // Person limit
    document.getElementById('decreaseLimit').addEventListener('click', () => this.changeLimit(-1));
    document.getElementById('increaseLimit').addEventListener('click', () => this.changeLimit(1));

    // Protection mode
    document.querySelectorAll('input[name="protectionMode"]').forEach(radio => {
      if (radio.value === this.settings.protectionMode) {
        radio.checked = true;
      }
      radio.addEventListener('change', (e) => this.handleModeChange(e.target.value));
    });

    // Advanced options
    document.getElementById('soundAlert').checked = this.settings.soundAlert;
    document.getElementById('soundAlert').addEventListener('change', (e) =>
      this.updateSetting('soundAlert', e.target.checked));

    document.getElementById('showNotification').checked = this.settings.showNotification;
    document.getElementById('showNotification').addEventListener('change', (e) =>
      this.updateSetting('showNotification', e.target.checked));

    document.getElementById('logActivity').checked = this.settings.logActivity;
    document.getElementById('logActivity').addEventListener('change', (e) =>
      this.updateSetting('logActivity', e.target.checked));

    // Site controls
    document.getElementById('pauseSiteBtn').addEventListener('click', () => this.toggleSitePause());

    // Footer buttons
    document.getElementById('registerFaceBtn').addEventListener('click', () => this.openFaceRegistration());
    document.getElementById('viewLogsBtn').addEventListener('click', () => this.viewLogs());
    document.getElementById('resetBtn').addEventListener('click', () => this.resetSettings());
  }

  openFaceRegistration() {
    chrome.tabs.create({
      url: chrome.runtime.getURL('face-registration.html')
    });
  }

  async handleMainToggle(enabled) {
    this.settings.enabled = enabled;
    await chrome.storage.sync.set({ enabled });

    await this.broadcastProtectionState(enabled);

    this.updateUI();
    this.showToast(enabled ? 'Protection Enabled' : 'Protection Disabled');
  }

  async broadcastProtectionState(enabled) {
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(
      tabs
        .filter(tab => tab.id && tab.url && /^https?:|^file:/.test(tab.url))
        .map(tab =>
          chrome.tabs.sendMessage(tab.id, {
            type: 'TOGGLE_PROTECTION',
            enabled
          })
        )
    );
  }

  async changeLimit(delta) {
    let newLimit = this.settings.personLimit + delta;
    newLimit = Math.max(1, Math.min(5, newLimit));

    if (newLimit !== this.settings.personLimit) {
      this.settings.personLimit = newLimit;
      await chrome.storage.sync.set({ personLimit: newLimit });

      document.getElementById('limitNumber').textContent = newLimit;

      // Notify content script
      if (this.currentTab) {
        chrome.tabs.sendMessage(this.currentTab.id, {
          type: 'UPDATE_LIMIT',
          limit: newLimit
        }).catch(() => { });
      }

      this.animateLimitChange();
    }
  }

  async handleModeChange(mode) {
    this.settings.protectionMode = mode;
    await chrome.storage.sync.set({ protectionMode: mode });

    // Notify content script
    if (this.currentTab) {
      chrome.tabs.sendMessage(this.currentTab.id, {
        type: 'UPDATE_MODE',
        mode
      }).catch(() => { });
    }

    this.showToast(`Mode: ${this.getModeName(mode)}`);
  }

  async updateSetting(key, value) {
    this.settings[key] = value;
    await chrome.storage.sync.set({ [key]: value });
  }

  async toggleSitePause() {
    if (!this.currentTab || !this.currentTab.url) return;

    const url = new URL(this.currentTab.url);
    const domain = url.hostname;

    const pausedSites = this.settings.pausedSites || [];
    const index = pausedSites.indexOf(domain);

    if (index > -1) {
      pausedSites.splice(index, 1);
      this.showToast(`Protection resumed on ${domain}`);
    } else {
      pausedSites.push(domain);
      this.showToast(`Protection paused on ${domain}`);
    }

    this.settings.pausedSites = pausedSites;
    await chrome.storage.sync.set({ pausedSites });

    // Notify content script
    chrome.tabs.sendMessage(this.currentTab.id, {
      type: 'TOGGLE_SITE_PAUSE',
      paused: index === -1
    }).catch(() => { });

    this.updatePauseButton(index === -1);
  }

  updatePauseButton(isPaused) {
    const btn = document.getElementById('pauseSiteBtn');
    const icon = btn.querySelector('.btn-icon');
    const text = btn.querySelector('.btn-text');

    if (isPaused) {
      icon.textContent = '▶️';
      text.textContent = 'Resume on This Site';
      btn.classList.add('paused');
    } else {
      icon.textContent = '⏸️';
      text.textContent = 'Pause on This Site';
      btn.classList.remove('paused');
    }
  }

  updateUI() {
    const statusIndicator = document.getElementById('statusIndicator');
    const statusText = statusIndicator.querySelector('.status-text');

    if (this.settings.enabled) {
      statusIndicator.classList.add('active');
      statusText.textContent = 'Active';
    } else {
      statusIndicator.classList.remove('active');
      statusText.textContent = 'Inactive';
    }

    document.getElementById('limitNumber').textContent = this.settings.personLimit;
  }

  async loadStats() {
    const stats = await chrome.storage.local.get({
      threatsBlocked: 0,
      activeTime: 0,
      sitesProtected: 0
    });

    document.getElementById('threatsBlocked').textContent = stats.threatsBlocked;
    document.getElementById('activeTime').textContent = this.formatTime(stats.activeTime);
    document.getElementById('sitesProtected').textContent = stats.sitesProtected;
  }

  formatTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    if (hours > 0) return `${hours}h`;
    const minutes = Math.floor(seconds / 60);
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
  }

  getModeName(mode) {
    const names = {
      blur: 'Blur Screen',
      popup: 'Alert Popup',
      block: 'Block Screen',
      overlay: 'Privacy Overlay'
    };
    return names[mode] || mode;
  }

  animateLimitChange() {
    const limitNumber = document.getElementById('limitNumber');
    limitNumber.style.transform = 'scale(1.3)';
    setTimeout(() => {
      limitNumber.style.transform = 'scale(1)';
    }, 200);
  }

  showToast(message) {
    // Create toast notification
    const toast = document.createElement('div');
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: linear-gradient(135deg, #6366f1, #8b5cf6);
      color: white;
      padding: 12px 24px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 10000;
      animation: slideUp 0.3s ease-out;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.animation = 'slideDown 0.3s ease-out';
      setTimeout(() => toast.remove(), 300);
    }, 2000);
  }

  async viewLogs() {
    const logs = await chrome.storage.local.get({ activityLogs: [] });
    console.log('Activity Logs:', logs.activityLogs);

    // Create a simple log viewer
    alert(`Activity Logs:\n\n${logs.activityLogs.slice(-10).map(log =>
      `${new Date(log.timestamp).toLocaleString()}: ${log.message}`
    ).join('\n')}\n\n(Check console for full logs)`);
  }

  async resetSettings() {
    if (confirm('Reset all settings to default?')) {
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();
      this.showToast('Settings reset successfully');
      setTimeout(() => window.location.reload(), 1000);
    }
  }
}

// Add CSS animations
const style = document.createElement('style');
style.textContent = `
  @keyframes slideUp {
    from {
      transform: translateX(-50%) translateY(20px);
      opacity: 0;
    }
    to {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
  }
  
  @keyframes slideDown {
    from {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
    to {
      transform: translateX(-50%) translateY(20px);
      opacity: 0;
    }
  }

  .limit-number {
    transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  }
`;
document.head.appendChild(style);

// Initialize popup
document.addEventListener('DOMContentLoaded', () => {
  new PopupController();
});
