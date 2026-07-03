// Simple Privacy Shield - Person Counter Only
class PrivacyShield {
    constructor() {
        this.settings = null;
        this.isEnabled = false;
        this.stream = null;
        this.videoElement = null;
        this.canvasElement = null;
        this.detectionInterval = null;
        this.isProtecting = false;
        this.currentFaceCount = 0;

        this.init();
    }

    async init() {
        await this.loadSettings();
        this.setupMessageListener();

        if (this.isEnabled) {
            await this.start();
        }
    }

    async loadSettings() {
        const result = await chrome.storage.sync.get({
            enabled: false,
            personLimit: 1,
            protectionMode: 'blur',
            soundAlert: false,
            pausedSites: []
        });

        this.settings = result;
        this.isEnabled = result.enabled;
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message) => {
            this.handleMessage(message);
        });
    }

    async handleMessage(message) {
        switch (message.type) {
            case 'TOGGLE_PROTECTION':
                this.isEnabled = message.enabled;
                if (this.isEnabled) {
                    await this.start();
                } else {
                    this.stop();
                }
                break;
            case 'UPDATE_LIMIT':
                this.settings.personLimit = message.limit;
                break;
            case 'UPDATE_MODE':
                this.settings.protectionMode = message.mode;
                break;
        }
    }

    async start() {
        console.log('🛡️ Privacy Shield: Starting...');

        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 640, height: 480, facingMode: 'user' }
            });

            this.videoElement = document.createElement('video');
            this.videoElement.style.cssText = 'position:fixed;top:-9999px;opacity:0';
            this.videoElement.srcObject = this.stream;
            this.videoElement.play();
            document.body.appendChild(this.videoElement);

            this.canvasElement = document.createElement('canvas');
            this.canvasElement.width = 640;
            this.canvasElement.height = 480;

            console.log('✅ Camera ready');

            // Start detection every 500ms
            this.detectionInterval = setInterval(() => this.detectPeople(), 500);

            this.showNotification('Privacy Shield Active', 'success');

        } catch (error) {
            console.error('❌ Camera error:', error);
            this.showNotification('Camera access denied', 'error');
        }
    }

    stop() {
        if (this.detectionInterval) clearInterval(this.detectionInterval);
        if (this.stream) this.stream.getTracks().forEach(t => t.stop());
        if (this.videoElement) this.videoElement.remove();
        this.removeProtection();
    }

    detectPeople() {
        if (!this.videoElement || !this.canvasElement) return;

        const ctx = this.canvasElement.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(this.videoElement, 0, 0, 640, 480);

        const imageData = ctx.getImageData(0, 0, 640, 480);
        const data = imageData.data;

        // Simple face detection by brightness
        let brightPixels = 0;
        for (let i = 0; i < data.length; i += 40) {
            const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
            if (brightness > 100) brightPixels++;
        }

        // Estimate number of people (very simple)
        const faceCount = brightPixels > 5000 ? (brightPixels > 15000 ? 2 : 1) : 0;

        this.currentFaceCount = faceCount;

        // Log every 10 detections
        if (Math.random() < 0.1) {
            console.log(`🔍 Detected: ${faceCount} person(s) | Limit: ${this.settings.personLimit}`);
        }

        // Block if more than limit
        if (faceCount > this.settings.personLimit) {
            if (!this.isProtecting) {
                console.warn(`⚠️ THREAT: ${faceCount} people (limit: ${this.settings.personLimit})`);
                this.applyProtection();
            }
        } else {
            if (this.isProtecting) {
                console.log('✅ Within limit - removing protection');
                this.removeProtection();
            }
        }
    }

    applyProtection() {
        this.isProtecting = true;

        if (this.protectionOverlay) return;

        const mode = this.settings.protectionMode;

        this.protectionOverlay = document.createElement('div');
        this.protectionOverlay.id = 'privacy-shield-overlay';

        if (mode === 'blur') {
            this.protectionOverlay.style.cssText = `
        position:fixed;top:0;left:0;width:100vw;height:100vh;
        backdrop-filter:blur(20px);z-index:2147483647;pointer-events:none;
      `;
        } else if (mode === 'block') {
            this.protectionOverlay.style.cssText = `
        position:fixed;top:0;left:0;width:100vw;height:100vh;
        background:#0f172a;z-index:2147483647;
        display:flex;align-items:center;justify-content:center;
      `;
            this.protectionOverlay.innerHTML = `
        <div style="text-align:center;color:white">
          <div style="font-size:96px">🛡️</div>
          <h1 style="font-size:48px">Screen Blocked</h1>
          <p style="font-size:20px;opacity:0.7">Too many people detected</p>
        </div>
      `;
        } else {
            this.protectionOverlay.style.cssText = `
        position:fixed;top:0;left:0;width:100vw;height:100vh;
        background:rgba(0,0,0,0.9);z-index:2147483647;pointer-events:none;
      `;
        }

        document.documentElement.appendChild(this.protectionOverlay);

        if (this.settings.soundAlert) {
            this.playSound();
        }
    }

    removeProtection() {
        if (this.protectionOverlay) {
            this.protectionOverlay.remove();
            this.protectionOverlay = null;
        }
        this.isProtecting = false;
    }

    playSound() {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 800;
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
        osc.start();
        osc.stop(ctx.currentTime + 0.5);
    }

    showNotification(message, type) {
        const colors = {
            success: '#10b981',
            error: '#ef4444',
            info: '#3b82f6'
        };

        const notif = document.createElement('div');
        notif.style.cssText = `
      position:fixed;top:20px;right:20px;
      background:${colors[type] || colors.info};
      color:white;padding:16px 24px;border-radius:12px;
      z-index:2147483646;font-family:Inter,sans-serif;
      font-size:14px;font-weight:600;
    `;
        notif.textContent = message;
        document.body.appendChild(notif);

        setTimeout(() => notif.remove(), 3000);
    }
}

// Initialize
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new PrivacyShield());
} else {
    new PrivacyShield();
}
