// Background Service Worker
class BackgroundService {
    constructor() {
        this.init();
    }

    init() {
        // Listen for extension installation
        chrome.runtime.onInstalled.addListener((details) => {
            if (details.reason === 'install') {
                this.handleInstall();
            }
        });

        // Listen for messages from content scripts
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            this.handleMessage(message, sender, sendResponse);
            return true; // Keep channel open for async response
        });

        // Track active time
        this.startTimeTracking();
    }

    async handleInstall() {
        // Set default settings
        await chrome.storage.sync.set({
            enabled: false,
            personLimit: 1,
            protectionMode: 'blur',
            soundAlert: false,
            showNotification: false,
            logActivity: true,
            pausedSites: []
        });

        // Initialize stats
        await chrome.storage.local.set({
            threatsBlocked: 0,
            activeTime: 0,
            sitesProtected: 0,
            activityLogs: []
        });

        // Open welcome page
        chrome.tabs.create({
            url: 'popup.html'
        });
    }

    async handleMessage(message, sender, sendResponse) {
        switch (message.type) {
            case 'THREAT_DETECTED':
                await this.handleThreatDetection(message, sender);
                sendResponse({ success: true });
                break;

            case 'LOG_ACTIVITY':
                await this.logActivity(message.data);
                sendResponse({ success: true });
                break;

            case 'INCREMENT_STAT':
                await this.incrementStat(message.stat);
                sendResponse({ success: true });
                break;

            case 'GET_SETTINGS':
                const settings = await chrome.storage.sync.get(null);
                sendResponse({ settings });
                break;

            default:
                sendResponse({ success: false, error: 'Unknown message type' });
        }
    }

    async handleThreatDetection(message, sender) {
        const { faceCount, limit } = message;

        // Increment threats blocked
        await this.incrementStat('threatsBlocked');

        // Log activity
        await this.logActivity({
            type: 'threat',
            message: `Detected ${faceCount} faces (limit: ${limit})`,
            url: sender.tab?.url,
            timestamp: Date.now()
        });

        // Show notification if enabled
        const settings = await chrome.storage.sync.get(['showNotification']);
        if (settings.showNotification) {
            this.showNotification(faceCount, limit);
        }

        // Play sound if enabled
        const soundSettings = await chrome.storage.sync.get(['soundAlert']);
        if (soundSettings.soundAlert) {
            // Note: Sound playback in service worker requires user interaction
            // We'll handle this in the content script instead
            chrome.tabs.sendMessage(sender.tab.id, {
                type: 'PLAY_ALERT_SOUND'
            }).catch(() => { });
        }
    }

    async incrementStat(statName) {
        const stats = await chrome.storage.local.get({ [statName]: 0 });
        stats[statName]++;
        await chrome.storage.local.set(stats);
    }

    async logActivity(data) {
        const { activityLogs = [] } = await chrome.storage.local.get('activityLogs');

        activityLogs.push({
            ...data,
            timestamp: data.timestamp || Date.now()
        });

        // Keep only last 100 logs
        if (activityLogs.length > 100) {
            activityLogs.shift();
        }

        await chrome.storage.local.set({ activityLogs });
    }

    showNotification(faceCount, limit) {
        chrome.notifications.create({
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: '🛡️ Privacy Shield Alert',
            message: `Unauthorized viewer detected! ${faceCount} faces detected (limit: ${limit})`,
            priority: 2
        });
    }

    startTimeTracking() {
        // Update active time every minute
        setInterval(async () => {
            const settings = await chrome.storage.sync.get(['enabled']);
            if (settings.enabled) {
                const stats = await chrome.storage.local.get({ activeTime: 0 });
                stats.activeTime += 60; // Add 60 seconds
                await chrome.storage.local.set(stats);
            }
        }, 60000); // Every minute
    }
}

// Initialize background service
new BackgroundService();
