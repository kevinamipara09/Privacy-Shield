// Professional Privacy Shield with TensorFlow.js BlazeFace Detection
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
        this.model = null;
        this.modelLoading = false;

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
                if (this.isProtecting) {
                    this.removeProtection();
                    this.applyProtection(this.currentFaceCount);
                }
                break;
        }
    }

    async loadBlazeFaceModel() {
        if (this.model || this.modelLoading) return;

        this.modelLoading = true;
        console.log('🔄 Loading BlazeFace model...');

        try {
            // Load TensorFlow.js and BlazeFace from CDN
            if (!window.tf) {
                await this.loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.11.0/dist/tf.min.js');
            }

            if (!window.blazeface) {
                await this.loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/blazeface@0.0.7/dist/blazeface.js');
            }

            // Load the model
            this.model = await blazeface.load();
            console.log('✅ BlazeFace model loaded successfully!');
            this.modelLoading = false;

        } catch (error) {
            console.error('❌ Failed to load BlazeFace:', error);
            this.modelLoading = false;
            throw error;
        }
    }

    loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

    async start() {
        console.log('🛡️ Privacy Shield: Starting with BlazeFace detection...');

        try {
            // Load AI model first
            this.showNotification('Loading AI model...', 'info');
            await this.loadBlazeFaceModel();

            // Request camera
            this.showNotification('Requesting camera access...', 'info');
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 640, height: 480, facingMode: 'user' }
            });

            // Create video element
            this.videoElement = document.createElement('video');
            this.videoElement.style.cssText = 'position:fixed;top:-9999px;opacity:0';
            this.videoElement.srcObject = this.stream;
            this.videoElement.setAttribute('playsinline', '');
            this.videoElement.setAttribute('autoplay', '');
            document.body.appendChild(this.videoElement);

            // Wait for video to be ready
            await new Promise((resolve) => {
                this.videoElement.onloadedmetadata = () => {
                    this.videoElement.play();
                    resolve();
                };
            });

            // Create canvas for visualization
            this.canvasElement = document.createElement('canvas');
            this.canvasElement.width = 640;
            this.canvasElement.height = 480;

            console.log('✅ Camera ready, starting detection...');

            // Start detection every 300ms (faster and more accurate)
            this.detectionInterval = setInterval(() => this.detectFaces(), 300);

            this.showNotification('Privacy Shield Active - AI Detection', 'success');
            this.showCameraIndicator();

        } catch (error) {
            console.error('❌ Startup error:', error);
            this.showNotification('Failed to start: ' + error.message, 'error');
        }
    }

    stop() {
        if (this.detectionInterval) {
            clearInterval(this.detectionInterval);
            this.detectionInterval = null;
        }
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;
        }
        if (this.videoElement) {
            this.videoElement.remove();
            this.videoElement = null;
        }
        this.removeProtection();
        this.removeCameraIndicator();
    }

    async detectFaces() {
        if (!this.videoElement || !this.model) return;

        try {
            // Use BlazeFace to detect faces
            const predictions = await this.model.estimateFaces(this.videoElement, false);

            const faceCount = predictions.length;
            this.currentFaceCount = faceCount;

            // Log periodically
            if (Math.random() < 0.05) { // 5% of the time
                console.log(`🔍 BlazeFace detected: ${faceCount} face(s) | Limit: ${this.settings.personLimit}`);

                // Log face details
                predictions.forEach((face, i) => {
                    const box = face.topLeft;
                    const size = face.bottomRight[0] - face.topLeft[0];
                    console.log(`   Face ${i + 1}: Position [${Math.round(box[0])}, ${Math.round(box[1])}], Size: ${Math.round(size)}px, Score: ${face.probability.toFixed(2)}`);
                });
            }

            // Apply protection logic
            if (faceCount > this.settings.personLimit) {
                if (!this.isProtecting) {
                    console.warn(`⚠️ THREAT: ${faceCount} faces detected (limit: ${this.settings.personLimit})`);
                    this.applyProtection(faceCount);
                }
            } else {
                if (this.isProtecting) {
                    console.log(`✅ ${faceCount} face(s) - within limit of ${this.settings.personLimit}`);
                    this.removeProtection();
                }
            }

        } catch (error) {
            console.error('Detection error:', error);
        }
    }

    applyProtection(faceCount) {
        this.isProtecting = true;

        if (this.protectionOverlay) return;

        const mode = this.settings.protectionMode;

        this.protectionOverlay = document.createElement('div');
        this.protectionOverlay.id = 'privacy-shield-overlay';

        if (mode === 'blur') {
            this.protectionOverlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        z-index: 2147483647;
        pointer-events: none;
        transition: backdrop-filter 0.3s ease;
      `;
        } else if (mode === 'block') {
            this.protectionOverlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: linear-gradient(135deg, #0f172a, #1e293b);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: Inter, sans-serif;
      `;
            this.protectionOverlay.innerHTML = `
        <div style="text-align: center; color: white;">
          <div style="font-size: 96px; margin-bottom: 24px; animation: pulse 2s ease-in-out infinite;">
            🛡️
          </div>
          <h1 style="font-size: 48px; font-weight: 700; margin-bottom: 16px;">
            Screen Blocked
          </h1>
          <p style="font-size: 20px; opacity: 0.7;">
            ${faceCount} people detected (limit: ${this.settings.personLimit})
          </p>
        </div>
        <style>
          @keyframes pulse {
            0%, 100% { transform: scale(1); opacity: 1; }
            50% { transform: scale(1.1); opacity: 0.8; }
          }
        </style>
      `;
        } else if (mode === 'popup') {
            this.protectionOverlay.innerHTML = `
        <div style="
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: linear-gradient(135deg, #ef4444, #dc2626);
          color: white;
          padding: 32px 48px;
          border-radius: 16px;
          box-shadow: 0 20px 60px rgba(0,0,0,0.5);
          z-index: 2147483647;
          text-align: center;
          font-family: Inter, sans-serif;
        ">
          <div style="font-size: 64px; margin-bottom: 16px;">🚨</div>
          <h2 style="font-size: 24px; font-weight: 700; margin-bottom: 12px;">
            Unauthorized Viewer Detected!
          </h2>
          <p style="font-size: 16px; opacity: 0.9;">
            ${faceCount} people detected (limit: ${this.settings.personLimit})
          </p>
        </div>
      `;
        } else {
            this.protectionOverlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: repeating-linear-gradient(
          0deg,
          rgba(0, 0, 0, 0.9) 0px,
          rgba(0, 0, 0, 0.9) 2px,
          transparent 2px,
          transparent 4px
        );
        z-index: 2147483647;
        pointer-events: none;
      `;
        }

        document.documentElement.appendChild(this.protectionOverlay);

        if (this.settings.soundAlert) {
            this.playSound();
        }

        // Notify background
        chrome.runtime.sendMessage({
            type: 'THREAT_DETECTED',
            faceCount,
            limit: this.settings.personLimit
        }).catch(() => { });
    }

    removeProtection() {
        if (this.protectionOverlay) {
            this.protectionOverlay.remove();
            this.protectionOverlay = null;
        }
        this.isProtecting = false;
    }

    playSound() {
        try {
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
        } catch (e) { }
    }

    showNotification(message, type) {
        const colors = {
            success: 'linear-gradient(135deg, #10b981, #059669)',
            error: 'linear-gradient(135deg, #ef4444, #dc2626)',
            info: 'linear-gradient(135deg, #3b82f6, #2563eb)'
        };

        const notif = document.createElement('div');
        notif.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: ${colors[type] || colors.info};
      color: white;
      padding: 16px 24px;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 2147483646;
      font-family: Inter, sans-serif;
      font-size: 14px;
      font-weight: 600;
      max-width: 300px;
      animation: slideIn 0.3s ease-out;
    `;
        notif.textContent = message;
        document.body.appendChild(notif);

        setTimeout(() => {
            notif.style.animation = 'slideOut 0.3s ease-out';
            setTimeout(() => notif.remove(), 300);
        }, 3000);
    }

    showCameraIndicator() {
        const indicator = document.createElement('div');
        indicator.id = 'privacy-shield-indicator';
        indicator.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: rgba(16, 185, 129, 0.95);
      color: white;
      padding: 10px 16px;
      border-radius: 20px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 2147483646;
      font-family: Inter, sans-serif;
      font-size: 12px;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 8px;
    `;
        indicator.innerHTML = `
      <div style="width: 8px; height: 8px; background: white; border-radius: 50%; animation: blink 2s ease-in-out infinite;"></div>
      <span>🛡️ AI Protection Active</span>
      <style>
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        @keyframes slideIn {
          from { transform: translateX(400px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        @keyframes slideOut {
          from { transform: translateX(0); opacity: 1; }
          to { transform: translateX(400px); opacity: 0; }
        }
      </style>
    `;
        document.body.appendChild(indicator);
    }

    removeCameraIndicator() {
        const indicator = document.getElementById('privacy-shield-indicator');
        if (indicator) indicator.remove();
    }
}

// Initialize
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new PrivacyShield());
} else {
    new PrivacyShield();
}
