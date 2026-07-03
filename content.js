// Content Script - Privacy Shield with Face Recognition
class PrivacyShield {
    constructor() {
        this.settings = null;
        this.isEnabled = false;
        this.isPaused = false;
        this.faceDetector = null;
        this.videoElement = null;
        this.canvasElement = null;
        this.stream = null;
        this.detectionInterval = null;
        this.protectionOverlay = null;
        this.currentFaceCount = 0;
        this.isProtecting = false;
        this.registeredUsers = []; // Authorized users
        this.recognizedFaces = []; // Currently recognized faces

        this.init();
    }

    async init() {
        await this.loadSettings();
        await this.loadRegisteredUsers();
        this.setupMessageListener();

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
            showNotification: false,
            logActivity: true,
            pausedSites: [],
            useFaceRecognition: true // New setting
        });

        this.settings = result;
        this.isEnabled = result.enabled;
    }

    async loadRegisteredUsers() {
        const { registeredUsers = [] } = await chrome.storage.local.get('registeredUsers');
        this.registeredUsers = registeredUsers;
        console.log(`🔐 Loaded ${this.registeredUsers.length} registered users`);
    }

    isPausedOnCurrentSite() {
        const domain = window.location.hostname;
        return this.settings.pausedSites.includes(domain);
    }

    setupMessageListener() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            this.handleMessage(message);
            sendResponse({ success: true });
        });
    }

    async handleMessage(message) {
        switch (message.type) {
            case 'TOGGLE_PROTECTION':
                this.isEnabled = message.enabled;
                if (this.isEnabled && !this.isPausedOnCurrentSite()) {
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
                    this.applyProtection(this.currentFaceCount);
                }
                break;

            case 'TOGGLE_SITE_PAUSE':
                this.isPaused = message.paused;
                if (this.isPaused) {
                    this.stop();
                } else if (this.isEnabled) {
                    await this.start();
                }
                break;

            case 'PLAY_ALERT_SOUND':
                this.playAlertSound();
                break;

            case 'RELOAD_USERS':
                await this.loadRegisteredUsers();
                break;
        }
    }

    async start() {
        console.log('🛡️ Privacy Shield: Starting protection...');

        try {
            this.showNotification('Requesting camera access...', 'info');

            this.stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                    facingMode: 'user'
                },
                audio: false
            });

            console.log('✅ Camera access granted');
            this.showNotification('Camera access granted! Protection active.', 'success');

            this.createVideoElement();
            this.videoElement.srcObject = this.stream;

            await new Promise((resolve) => {
                this.videoElement.onloadedmetadata = () => {
                    this.videoElement.play();
                    resolve();
                };
            });

            console.log('✅ Video stream ready');
            await this.loadFaceDetection();
            this.startDetection();
            this.logActivity('Privacy Shield activated');
            this.showCameraIndicator();

        } catch (error) {
            console.error('❌ Failed to start Privacy Shield:', error);

            if (error.name === 'NotAllowedError') {
                this.showError('Camera access denied. Please allow camera permissions.');
            } else if (error.name === 'NotFoundError') {
                this.showError('No camera found. Please connect a camera.');
            } else {
                this.showError(`Failed to start: ${error.message}`);
            }
        }
    }

    stop() {
        if (this.detectionInterval) {
            clearInterval(this.detectionInterval);
            this.detectionInterval = null;
        }

        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }

        if (this.videoElement) {
            this.videoElement.remove();
            this.videoElement = null;
        }

        this.removeProtection();
        this.removeCameraIndicator();
        this.logActivity('Privacy Shield deactivated');
    }

    createVideoElement() {
        this.videoElement = document.createElement('video');
        this.videoElement.style.cssText = `
      position: fixed;
      top: -9999px;
      left: -9999px;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
      z-index: -1;
    `;
        this.videoElement.setAttribute('playsinline', '');
        this.videoElement.setAttribute('autoplay', '');
        document.body.appendChild(this.videoElement);

        this.canvasElement = document.createElement('canvas');
        this.canvasElement.width = 640;
        this.canvasElement.height = 480;
    }

    async loadFaceDetection() {
        console.log('🔍 Loading enhanced face detection with strict access control...');

        this.faceDetector = {
            previousFrame: null,
            detectionCount: 0,

            detect: async (video, canvas) => {
                // Use willReadFrequently for better performance with multiple getImageData calls
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const data = imageData.data;

                // Analyze FRONT face region (center-top)
                let frontBrightPixels = 0;
                let frontDarkPixels = 0;
                const frontFaceY = canvas.height * 0.2;
                const frontFaceHeight = canvas.height * 0.4;

                for (let y = frontFaceY; y < frontFaceY + frontFaceHeight; y++) {
                    for (let x = canvas.width * 0.3; x < canvas.width * 0.7; x++) {
                        const i = (Math.floor(y) * canvas.width + Math.floor(x)) * 4;
                        const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;

                        if (brightness > 100) frontBrightPixels++;
                        if (brightness < 50) frontDarkPixels++;
                    }
                }

                // Analyze BACK region (detect back of head - darker, more uniform)
                // STRICT: Only trigger for very obvious back-of-head patterns
                let backDarkPixels = 0;
                let backUniformity = 0;
                const backRegionY = canvas.height * 0.15;
                const backRegionHeight = canvas.height * 0.5;

                let prevBrightness = 0;
                let uniformCount = 0;
                for (let y = backRegionY; y < backRegionY + backRegionHeight; y += 3) {
                    for (let x = canvas.width * 0.25; x < canvas.width * 0.75; x += 3) {
                        const i = (Math.floor(y) * canvas.width + Math.floor(x)) * 4;
                        const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;

                        if (brightness < 80) backDarkPixels++; // Stricter: < 80 instead of < 100

                        // Check uniformity (back of head is more uniform than face)
                        if (prevBrightness > 0) {
                            const diff = Math.abs(brightness - prevBrightness);
                            if (diff < 15) { // Stricter: < 15 instead of < 20
                                backUniformity++;
                                uniformCount++;
                            }
                        }
                        prevBrightness = brightness;
                    }
                }

                const totalFrontPixels = frontBrightPixels + frontDarkPixels;
                const hasFrontFace = totalFrontPixels > 1000 && frontBrightPixels > 500;

                // MUCH STRICTER back detection to avoid false positives
                const backRatio = backDarkPixels / 5000;
                const uniformityRatio = backUniformity / 1000;

                // Only trigger if VERY dark, VERY uniform, AND no front face
                // Increased thresholds: 0.6 dark (was 0.4), 0.75 uniform (was 0.6)
                const hasBackOfHead = backRatio > 0.6 && uniformityRatio > 0.75 && !hasFrontFace && uniformCount > 800;

                // Extract face descriptor for recognition
                const faceDescriptor = this.extractFaceDescriptor(canvas);

                let faceCount = 0;
                let isAuthorized = false;
                let isBackOfHead = false;

                if (hasFrontFace && faceDescriptor) {
                    faceCount = 1;
                    // Check if face matches any registered user
                    isAuthorized = await this.recognizeFace(faceDescriptor);
                } else if (hasBackOfHead) {
                    faceCount = 1;
                    isBackOfHead = true;
                    isAuthorized = false; // Back of head is never authorized
                }

                return {
                    detections: Array(faceCount).fill({}).map(() => ({
                        boundingBox: { x: 100, y: 100, width: 100, height: 120 },
                        score: 0.9,
                        isAuthorized,
                        isBackOfHead
                    }))
                };
            }
        };

        console.log('✅ Enhanced face detection loaded - Strict mode active');
    }

    extractFaceDescriptor(canvas) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imageData.data;

        const descriptor = [];
        const regions = 25; // Increased from 16 to 25 for better accuracy
        const regionWidth = canvas.width / 5;
        const regionHeight = canvas.height / 5;

        for (let ry = 0; ry < 5; ry++) {
            for (let rx = 0; rx < 5; rx++) {
                let avgR = 0, avgG = 0, avgB = 0, count = 0;

                for (let y = ry * regionHeight; y < (ry + 1) * regionHeight; y += 3) {
                    for (let x = rx * regionWidth; x < (rx + 1) * regionWidth; x += 3) {
                        const i = (Math.floor(y) * canvas.width + Math.floor(x)) * 4;
                        avgR += data[i];
                        avgG += data[i + 1];
                        avgB += data[i + 2];
                        count++;
                    }
                }

                descriptor.push(avgR / count, avgG / count, avgB / count);
            }
        }

        return descriptor;
    }

    async recognizeFace(currentDescriptor) {
        if (this.registeredUsers.length === 0) {
            console.warn('⚠️ No registered users found - blocking access');
            return false; // No registered users, treat as unauthorized
        }

        let bestMatch = null;
        let bestSimilarity = 0;

        console.log(`🔍 Checking against ${this.registeredUsers.length} registered user(s)...`);

        for (const user of this.registeredUsers) {
            const decryptedData = await this.decryptFaceData(user.faceData);
            if (!decryptedData || !decryptedData.faceDescriptor) {
                console.warn(`⚠️ Failed to decrypt data for user: ${user.name}`);
                continue;
            }

            const similarity = this.calculateSimilarity(currentDescriptor, decryptedData.faceDescriptor);

            console.log(`   Comparing with ${user.name}: ${(similarity * 100).toFixed(1)}% match`);

            if (similarity > bestSimilarity) {
                bestSimilarity = similarity;
                bestMatch = user;
            }
        }

        // LOWERED threshold to 60% for easier recognition
        if (bestSimilarity > 0.60) {
            console.log(`✅ RECOGNIZED: ${bestMatch.name} (${(bestSimilarity * 100).toFixed(1)}% match)`);
            return true;
        }

        // Log close matches for debugging
        if (bestSimilarity > 0.4) {
            console.warn(`⚠️ CLOSE MATCH: ${bestMatch?.name || 'Unknown'} (${(bestSimilarity * 100).toFixed(1)}% - below 60% threshold)`);
            console.warn(`   → Try re-registering in current lighting conditions`);
        } else {
            console.warn(`❌ NO MATCH: Best similarity was ${(bestSimilarity * 100).toFixed(1)}%`);
        }

        return false; // No match found
    }

    calculateSimilarity(desc1, desc2) {
        if (!desc1 || !desc2 || desc1.length !== desc2.length) return 0;

        let sum = 0;
        let maxDiff = 0;

        for (let i = 0; i < desc1.length; i++) {
            const diff = Math.abs(desc1[i] - desc2[i]);
            sum += diff;
            maxDiff = Math.max(maxDiff, 255); // Max possible difference per channel
        }

        const avgDiff = sum / desc1.length;
        const similarity = 1 - (avgDiff / maxDiff);

        return Math.max(0, Math.min(1, similarity));
    }

    async decryptFaceData(encryptedData) {
        try {
            const calculatedChecksum = this.calculateChecksum(encryptedData.data);
            if (calculatedChecksum !== encryptedData.checksum) {
                throw new Error('Data integrity check failed');
            }

            const jsonStr = atob(encryptedData.data);
            return JSON.parse(jsonStr);
        } catch (error) {
            console.error('Decryption error:', error);
            return null;
        }
    }

    calculateChecksum(str) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }
        return hash.toString(36);
    }

    startDetection() {
        // More frequent detection for maximum accuracy - every 200ms
        this.detectionInterval = setInterval(async () => {
            await this.detectFaces();
        }, 200); // Increased from 500ms to 200ms
        console.log('🔍 Detection running every 200ms for maximum accuracy');
    }

    async detectFaces() {
        if (!this.videoElement || !this.faceDetector || !this.canvasElement) return;

        try {
            const result = await this.faceDetector.detect(this.videoElement, this.canvasElement);
            const detections = result.detections;

            // Check if NO registered users exist
            const hasRegisteredUsers = this.registeredUsers.length > 0;

            if (!hasRegisteredUsers && detections.length > 0) {
                // STRICT MODE: No registered users = block everything
                if (!this.isProtecting) {
                    console.warn('⚠️ STRICT MODE: No registered users - blocking all access!');
                    this.onThreatDetected(detections.length, detections.length, false);
                }
                this.applyProtection(detections.length);
                return;
            }

            // Count different types of detections
            const authorizedCount = detections.filter(d => d.isAuthorized && !d.isBackOfHead).length;
            const unauthorizedCount = detections.filter(d => !d.isAuthorized && !d.isBackOfHead).length;
            const backOfHeadCount = detections.filter(d => d.isBackOfHead).length;

            this.currentFaceCount = detections.length;

            // Log periodically (every 5 seconds at 200ms = every 25 detections)
            if (this.faceDetector.detectionCount % 25 === 0) {
                console.log(`🔍 Detected: ${detections.length} | ✅ Authorized: ${authorizedCount} | ⚠️ Unauthorized: ${unauthorizedCount} | 👤 Back: ${backOfHeadCount}`);
            }
            this.faceDetector.detectionCount++;

            // Handle back of head detection (warning only)
            if (backOfHeadCount > 0 && unauthorizedCount === 0) {
                this.showBackOfHeadWarning();
                // Don't trigger full protection for back of head
                if (this.isProtecting) {
                    this.removeProtection();
                }
                return;
            }

            // STRICT: Trigger protection if ANY unauthorized faces OR if no faces detected but we had authorized before
            if (unauthorizedCount > 0) {
                if (!this.isProtecting) {
                    console.warn(`⚠️ STRICT THREAT: ${unauthorizedCount} UNAUTHORIZED face(s) detected!`);
                    this.onThreatDetected(detections.length, unauthorizedCount, true);
                }
                this.applyProtection(detections.length);
            } else if (authorizedCount > 0) {
                // Only authorized faces - allow access
                if (this.isProtecting) {
                    console.log('✅ All faces authorized - removing protection');
                    this.removeProtection();
                }
                this.removeBackOfHeadWarning();
            } else if (detections.length === 0 && hasRegisteredUsers) {
                // No faces detected but we have registered users - safe
                if (this.isProtecting) {
                    this.removeProtection();
                }
                this.removeBackOfHeadWarning();
            }
        } catch (error) {
            console.error('Face detection error:', error);
        }
    }

    onThreatDetected(totalFaces, unauthorizedFaces, hasRegisteredUsers) {
        this.isProtecting = true;

        const message = hasRegisteredUsers
            ? `Threat: ${unauthorizedFaces} unauthorized face(s) detected`
            : `STRICT MODE: No registered users - access denied`;

        chrome.runtime.sendMessage({
            type: 'THREAT_DETECTED',
            faceCount: totalFaces,
            unauthorizedCount: unauthorizedFaces,
            limit: this.settings.personLimit,
            strictMode: !hasRegisteredUsers
        }).catch(() => { });

        this.logActivity(message);

        if (this.settings.soundAlert) {
            this.playAlertSound();
        }
    }

    applyProtection(faceCount) {
        const mode = this.settings.protectionMode;

        switch (mode) {
            case 'blur':
                this.applyBlur();
                break;
            case 'popup':
                this.showAlertPopup(faceCount);
                break;
            case 'block':
                this.blockScreen();
                break;
            case 'overlay':
                this.showPrivacyOverlay();
                break;
        }
    }

    applyBlur() {
        if (!this.protectionOverlay) {
            this.protectionOverlay = document.createElement('div');
            this.protectionOverlay.id = 'privacy-shield-blur';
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
            document.documentElement.appendChild(this.protectionOverlay);
        }
    }

    showAlertPopup(faceCount) {
        if (!this.protectionOverlay) {
            this.protectionOverlay = document.createElement('div');
            this.protectionOverlay.id = 'privacy-shield-popup';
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
          animation: shake 0.5s ease-in-out;
        ">
          <div style="font-size: 64px; margin-bottom: 16px;">🚨</div>
          <h2 style="font-size: 24px; font-weight: 700; margin-bottom: 12px;">
            Unauthorized Viewer Detected!
          </h2>
          <p style="font-size: 16px; opacity: 0.9;">
            Unrecognized face detected
          </p>
        </div>
        <style>
          @keyframes shake {
            0%, 100% { transform: translate(-50%, -50%) rotate(0deg); }
            25% { transform: translate(-50%, -50%) rotate(-5deg); }
            75% { transform: translate(-50%, -50%) rotate(5deg); }
          }
        </style>
      `;
            document.documentElement.appendChild(this.protectionOverlay);
        }
    }

    blockScreen() {
        if (!this.protectionOverlay) {
            this.protectionOverlay = document.createElement('div');
            this.protectionOverlay.id = 'privacy-shield-block';
            this.protectionOverlay.innerHTML = `
        <div style="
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
        ">
          <div style="text-align: center; color: white;">
            <div style="font-size: 96px; margin-bottom: 24px; animation: pulse 2s ease-in-out infinite;">
              🛡️
            </div>
            <h1 style="font-size: 48px; font-weight: 700; margin-bottom: 16px;">
              Screen Blocked
            </h1>
            <p style="font-size: 20px; opacity: 0.7;">
              Unauthorized viewer detected
            </p>
          </div>
          <style>
            @keyframes pulse {
              0%, 100% { transform: scale(1); opacity: 1; }
              50% { transform: scale(1.1); opacity: 0.8; }
            }
          </style>
        </div>
      `;
            document.documentElement.appendChild(this.protectionOverlay);
        }
    }

    showPrivacyOverlay() {
        if (!this.protectionOverlay) {
            this.protectionOverlay = document.createElement('div');
            this.protectionOverlay.id = 'privacy-shield-overlay';
            this.protectionOverlay.innerHTML = `
        <div style="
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
        ">
          <div style="
            position: absolute;
            top: 20px;
            right: 20px;
            background: rgba(239, 68, 68, 0.95);
            color: white;
            padding: 12px 24px;
            border-radius: 8px;
            font-family: Inter, sans-serif;
            font-size: 14px;
            font-weight: 600;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
          ">
            ⚠️ Unauthorized Viewer
          </div>
        </div>
      `;
            document.documentElement.appendChild(this.protectionOverlay);
        }
    }

    showBackOfHeadWarning() {
        // Check if warning already exists
        if (document.getElementById('privacy-shield-back-warning')) return;

        const warning = document.createElement('div');
        warning.id = 'privacy-shield-back-warning';
        warning.style.cssText = `
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: linear-gradient(135deg, #f59e0b, #f97316);
      color: white;
      padding: 12px 24px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 2147483646;
      font-family: Inter, sans-serif;
      font-size: 14px;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 10px;
      animation: slideDown 0.3s ease-out;
    `;
        warning.innerHTML = `
      <span style="font-size: 20px;">👤</span>
      <span>Someone is behind you</span>
      <style>
        @keyframes slideDown {
          from { transform: translateX(-50%) translateY(-20px); opacity: 0; }
          to { transform: translateX(-50%) translateY(0); opacity: 1; }
        }
      </style>
    `;
        document.body.appendChild(warning);

        console.log('⚠️ Back of head detected - showing warning');
    }

    removeBackOfHeadWarning() {
        const warning = document.getElementById('privacy-shield-back-warning');
        if (warning) {
            warning.style.animation = 'slideUp 0.3s ease-out';
            setTimeout(() => warning.remove(), 300);
        }
    }

    removeProtection() {
        if (this.protectionOverlay) {
            this.protectionOverlay.remove();
            this.protectionOverlay = null;
        }
        this.isProtecting = false;
    }

    playAlertSound() {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);

        oscillator.frequency.value = 800;
        oscillator.type = 'sine';

        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5);

        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.5);
    }

    showError(message) {
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #ef4444, #dc2626);
      color: white;
      padding: 16px 24px;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 2147483647;
      font-family: Inter, sans-serif;
      font-size: 14px;
      font-weight: 600;
      max-width: 300px;
    `;
        errorDiv.textContent = message;
        document.body.appendChild(errorDiv);

        setTimeout(() => errorDiv.remove(), 5000);
    }

    showNotification(message, type = 'info') {
        const colors = {
            info: 'linear-gradient(135deg, #3b82f6, #2563eb)',
            success: 'linear-gradient(135deg, #10b981, #059669)',
            error: 'linear-gradient(135deg, #ef4444, #dc2626)'
        };

        const notification = document.createElement('div');
        notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: ${colors[type]};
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
        notification.textContent = message;
        document.body.appendChild(notification);

        setTimeout(() => {
            notification.style.animation = 'slideOut 0.3s ease-out';
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    showCameraIndicator() {
        const indicator = document.createElement('div');
        indicator.id = 'privacy-shield-camera-indicator';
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
      <span>🛡️ Privacy Shield Active</span>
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
        const indicator = document.getElementById('privacy-shield-camera-indicator');
        if (indicator) {
            indicator.remove();
        }
    }

    logActivity(message) {
        if (this.settings.logActivity) {
            chrome.runtime.sendMessage({
                type: 'LOG_ACTIVITY',
                data: {
                    type: 'info',
                    message,
                    url: window.location.href,
                    timestamp: Date.now()
                }
            }).catch(() => { });
        }
    }
}

// Initialize Privacy Shield
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        new PrivacyShield();
    });
} else {
    new PrivacyShield();
}
