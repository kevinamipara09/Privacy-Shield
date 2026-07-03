// Privacy Shield with MediaPipe Face Detection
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
        this.faceDetector = null;
        this.isStarting = false;
        this.pendingStart = false;

        this.init();
    }

    async init() {
        await this.loadSettings();
        this.setupMessageListener();
        this.setupStorageListener();

        if (this.isEnabled && !this.isPausedOnCurrentSite()) {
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

    setupStorageListener() {
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== 'sync') return;

            if (changes.enabled) {
                this.isEnabled = changes.enabled.newValue;
                if (this.isEnabled && !this.isPausedOnCurrentSite()) {
                    this.start();
                } else {
                    this.stop();
                }
            }
        });
    }

    isPausedOnCurrentSite() {
        return (this.settings?.pausedSites || []).includes(window.location.hostname);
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

    async loadFaceDetection() {
        console.log('🔍 Loading MediaPipe Face Detection...');

        try {
            // Check if MediaPipe Vision is available
            if (typeof FaceDetector === 'undefined') {
                console.log('📦 MediaPipe not available, using built-in detection');
                this.faceDetector = this.createBasicDetector();
                return;
            }

            // Use MediaPipe Face Detection API
            this.faceDetector = await FaceDetector.create();
            console.log('✅ MediaPipe Face Detection loaded!');

        } catch (error) {
            console.warn('⚠️ MediaPipe failed, using basic detection:', error);
            this.faceDetector = this.createBasicDetector();
        }
    }

    createBasicDetector() {
        // Fallback: Enhanced basic face detection
        return {
            detect: async (video) => {
                const canvas = this.canvasElement;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });

                canvas.width = video.videoWidth || 640;
                canvas.height = video.videoHeight || 480;
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;

                // Detect faces using skin tone and brightness analysis
                const faces = [];
                const gridSize = 80; // Check in 80x80 pixel blocks

                for (let y = 0; y < canvas.height - gridSize; y += gridSize) {
                    for (let x = 0; x < canvas.width - gridSize; x += gridSize) {
                        if (this.isFaceRegion(data, x, y, gridSize, canvas.width)) {
                            faces.push({
                                boundingBox: {
                                    x, y,
                                    width: gridSize,
                                    height: gridSize
                                }
                            });
                        }
                    }
                }

                // Merge overlapping detections
                const merged = this.mergeOverlapping(faces);

                return merged;
            }
        };
    }

    isFaceRegion(data, startX, startY, size, canvasWidth) {
        let skinPixels = 0;
        let brightPixels = 0;
        let totalPixels = 0;

        for (let y = startY; y < startY + size; y += 4) {
            for (let x = startX; x < startX + size; x += 4) {
                const i = (y * canvasWidth + x) * 4;
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];

                const brightness = (r + g + b) / 3;

                // Skin tone detection (simplified)
                const isSkin = r > 95 && g > 40 && b > 20 &&
                    r > g && r > b &&
                    Math.abs(r - g) > 15;

                if (isSkin) skinPixels++;
                if (brightness > 80 && brightness < 220) brightPixels++;
                totalPixels++;
            }
        }

        const skinRatio = skinPixels / totalPixels;
        const brightRatio = brightPixels / totalPixels;

        // Face if enough skin tone and good brightness
        return skinRatio > 0.3 && brightRatio > 0.4;
    }

    mergeOverlapping(faces) {
        if (faces.length === 0) return [];

        const merged = [];
        const used = new Set();

        for (let i = 0; i < faces.length; i++) {
            if (used.has(i)) continue;

            let group = [faces[i]];
            used.add(i);

            for (let j = i + 1; j < faces.length; j++) {
                if (used.has(j)) continue;

                if (this.overlaps(faces[i].boundingBox, faces[j].boundingBox)) {
                    group.push(faces[j]);
                    used.add(j);
                }
            }

            // Take the largest box from the group
            const largest = group.reduce((max, face) => {
                const maxArea = max.boundingBox.width * max.boundingBox.height;
                const faceArea = face.boundingBox.width * face.boundingBox.height;
                return faceArea > maxArea ? face : max;
            });

            merged.push(largest);
        }

        return merged;
    }

    overlaps(box1, box2) {
        return !(box1.x + box1.width < box2.x ||
            box2.x + box2.width < box1.x ||
            box1.y + box1.height < box2.y ||
            box2.y + box2.height < box1.y);
    }

    async start() {
        if (this.stream || this.isStarting) {
            this.pendingStart = true;
            return;
        }

        this.isStarting = true;
        console.log('🛡️ Privacy Shield: Starting...');

        try {
            this.showNotification('Starting Privacy Shield...', 'info');

            // Load face detection
            await this.loadFaceDetection();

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

            // Create canvas
            this.canvasElement = document.createElement('canvas');
            this.canvasElement.width = 640;
            this.canvasElement.height = 480;

            console.log('✅ Camera ready, starting detection...');

            // Start detection every 400ms
            this.detectionInterval = setInterval(() => this.detectFaces(), 400);

            this.showNotification('Privacy Shield Active!', 'success');
            this.showCameraIndicator();

        } catch (error) {
            console.error('❌ Startup error:', error);
            this.showNotification('Failed: ' + error.message, 'error');
        } finally {
            this.isStarting = false;
            if (this.pendingStart) {
                this.pendingStart = false;
                if (!this.stream && this.isEnabled && !this.isPausedOnCurrentSite()) {
                    await this.start();
                }
            }
        }
    }

    stop() {
        this.pendingStart = false;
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
        if (!this.videoElement || !this.faceDetector) return;

        try {
            const faces = await this.faceDetector.detect(this.videoElement);
            const faceCount = faces.length;
            this.currentFaceCount = faceCount;

            // Log periodically
            if (Math.random() < 0.05) {
                console.log(`🔍 Detected: ${faceCount} face(s) | Limit: ${this.settings.personLimit}`);
            }

            // Apply protection logic
            if (faceCount > this.settings.personLimit) {
                if (!this.isProtecting) {
                    console.warn(`⚠️ THREAT: ${faceCount} faces (limit: ${this.settings.personLimit})`);
                    this.applyProtection(faceCount);
                }
            } else {
                if (this.isProtecting) {
                    console.log(`✅ ${faceCount} face(s) - within limit`);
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
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
        z-index: 2147483647; pointer-events: none;
      `;
        } else if (mode === 'block') {
            this.protectionOverlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: linear-gradient(135deg, #0f172a, #1e293b);
        z-index: 2147483647; display: flex; align-items: center;
        justify-content: center; font-family: Inter, sans-serif;
      `;
            this.protectionOverlay.innerHTML = `
        <div style="text-align: center; color: white;">
          <div style="font-size: 96px; margin-bottom: 24px;">🛡️</div>
          <h1 style="font-size: 48px; font-weight: 700; margin-bottom: 16px;">
            Screen Blocked
          </h1>
          <p style="font-size: 20px; opacity: 0.7;">
            ${faceCount} people detected (limit: ${this.settings.personLimit})
          </p>
        </div>
      `;
        } else {
            this.protectionOverlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: rgba(0,0,0,0.9); z-index: 2147483647; pointer-events: none;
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
      position: fixed; top: 20px; right: 20px;
      background: ${colors[type] || colors.info};
      color: white; padding: 16px 24px; border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3); z-index: 2147483646;
      font-family: Inter, sans-serif; font-size: 14px; font-weight: 600;
      max-width: 300px;
    `;
        notif.textContent = message;
        document.body.appendChild(notif);

        setTimeout(() => notif.remove(), 3000);
    }

    showCameraIndicator() {
        const indicator = document.createElement('div');
        indicator.id = 'privacy-shield-indicator';
        indicator.style.cssText = `
      position: fixed; bottom: 20px; right: 20px;
      background: rgba(16, 185, 129, 0.95); color: white;
      padding: 10px 16px; border-radius: 20px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3); z-index: 2147483646;
      font-family: Inter, sans-serif; font-size: 12px; font-weight: 600;
      display: flex; align-items: center; gap: 8px;
    `;
        indicator.innerHTML = `
      <div style="width: 8px; height: 8px; background: white; border-radius: 50%; animation: blink 2s ease-in-out infinite;"></div>
      <span>🛡️ Protection Active</span>
      <style>
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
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
