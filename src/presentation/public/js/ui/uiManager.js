class UIManager {
    constructor() {
        this.ensureStylesheets();
        this.modalId = 'auth-prompt-modal';
        this.injectModalHTML();
        // NUEVO: Inyectar Modal de Video
        this.injectVideoModalHTML();
        // Inyectar Visor de Medios (Imágenes)
        this.injectMediaViewerHTML();

        // Verificar estado de pago al cargar
        this.checkPaymentStatus();

        // NUEVO: Lógica de Botón "Atrás" para Modales
        this.openModals = new Set();
        window.addEventListener('popstate', (e) => this.handlePopState(e));

        // ✅ NUEVO: Monitor de Conectividad
        this.isOnline = navigator.onLine;
        this.injectStatusPillHTML();

        // Sincronizar estado inicial inmediatamente
        this.handleConnectivityChange(this.isOnline);

        window.addEventListener('online', () => this.handleConnectivityChange(true));
        window.addEventListener('offline', () => this.handleConnectivityChange(false));
    }

    /** Component styles load once, including on pages without the full workspace shell. */
    ensureStylesheets() {
        for (const file of ['modal', 'ui-overlays']) {
            if (document.querySelector('link[href*="/css/' + file + '.css"]')) continue;
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = '/css/' + file + '.css?v=' + (window.AppConfig?.ASSET_VERSION || '1');
            document.head.append(link);
        }
    }

    /**
     * Gestión de Resiliencia de Red
     */
    injectStatusPillHTML() {
        if (document.getElementById('status-pill-container')) return;
        const div = document.createElement('div');
        div.id = 'status-pill-container';
        div.className = 'status-pill-container';
        div.setAttribute('role', 'status');
        div.setAttribute('aria-live', 'polite');
        div.innerHTML = `
            <div id="status-pill" class="status-pill">
                <span class="status-dot"></span>
                <span id="status-text">Sin conexión</span>
            </div>
        `;
        document.body.appendChild(div);
    }

    handleConnectivityChange(isOnline) {
        this.isOnline = isOnline;
        clearTimeout(this._connectivityTimer);
        const container = document.getElementById('status-pill-container');
        const pill = document.getElementById('status-pill');
        const text = document.getElementById('status-text');
        if (!isOnline) {
            pill.className = 'status-pill offline';
            text.textContent = 'Sin conexión - Trabajando localmente';
            container.classList.add('active');
            this._wasOffline = true;
            return;
        }
        if (!this._wasOffline) {
            container.classList.remove('active');
            return;
        }
        pill.className = 'status-pill online';
        text.textContent = 'Conectado';
        container.classList.add('active');
        this._connectivityTimer = setTimeout(() => {
            container.classList.remove('active');
            this._wasOffline = false;
        }, 3000);
    }

    /**
     * safeFetch: Wrapper robusto sobre fetch con reintentos automáticos.
     * Ideal para microcortes.
     */
    async safeFetch(url, options = {}, retries = 3, backoff = 1000) {
        const canRetry = !options.method || options.method === 'GET' || options.isRetryable === true;

        for (let i = 0; i < retries; i++) {
            try {
                // Si estamos offline y no es un reintento, avisar al UI
                if (!navigator.onLine && i === 0) {
                    this.handleConnectivityChange(false);
                }

                // ✅ USAR NETWORK SERVICE (CENTRALIZADO)
                const response = await window.NetworkService.fetch(url, options);

                // Si la respuesta es OK o no es reintentable (ej. 401, 400), salir
                if (response.ok || response.status < 500) return response;

                // Si es un error 500+ y es reintentable, seguimos al catch para el backoff
                throw new Error(`Server Error: ${response.status}`);

            } catch (err) {
                // Si es un error de autorización (401/403), NetworkService ya disparó el logout
                if (err.message === 'Unauthorized') throw err;

                const isNetworkError = err.name === 'TypeError' || err.message.includes('fetch');

                // Si no es reintentable o es el último intento, propagar el error
                if (!canRetry || i === retries - 1 || (!isNetworkError && i === 0)) {
                    // Si falló por red definitiva, avisar
                    if (isNetworkError) this.handleConnectivityChange(false);
                    throw err;
                }

                // Esperar antes de reintentar (Exponential Backoff)
                console.warn(`🔄 Error de red. Reintentando (${i + 1}/${retries}) en ${backoff}ms...`);
                await new Promise(res => setTimeout(res, backoff));
                backoff *= 2; // Duplicar tiempo de espera
            }
        }
    }

    handlePopState(event) {
        // Cerrar todos los modales abiertos si el usuario navega hacia atrás físicamente
        if (this.openModals.size > 0) {
            this.openModals.forEach(modalId => {
                const modal = document.getElementById(modalId);
                if (modal) {
                    if (modalId === 'lightboxModal') {
                        if (typeof window.closeLightbox === 'function') {
                            window.closeLightbox(true);
                        } else if (modal.classList.contains('active')) {
                            modal.classList.remove('active');
                        }
                    } else if (modal.classList.contains('active')) {
                        this._unbindModalEscape(modal);
                        modal.classList.remove('active', 'visible', 'open');
                        // Limpiar posible estilo inline residual para no romper futuras aperturas dependientes de la clase CSS
                        if (modal.style.display === 'none' || modal.style.display === 'flex') {
                            modal.style.display = '';
                        }
                        if (modalId === 'welcome-freemium-modal' && typeof modal.remove === 'function') {
                            modal.remove();
                        }
                    } else if (modalId === 'note-modal-overlay') {
                        if (window.repasoNotesUI && typeof window.repasoNotesUI.closeNoteModal === 'function') {
                            window.repasoNotesUI.closeNoteModal();
                        } else {
                            modal.classList.remove('open');
                        }
                    } else {
                        // Comportamiento regular para modales inyectados (como auth o video)
                        modal.style.display = 'none';
                        if (modalId === this.modalId && typeof this._authModalOnClose === 'function') {
                            const cb = this._authModalOnClose;
                            this._authModalOnClose = null;
                            cb();
                        }
                    }
                }
            });
            this.openModals.clear();
            this._modalHistoryStack = [];
            document.body.classList.remove('modal-open');
        }
    }

    /**
     * Registra el modal en la historia para cerrarlo con botón Atrás.
     */
    pushModalState(modalId) {
        if (window.tooltipManager && typeof window.tooltipManager.hideTooltip === 'function') {
            window.tooltipManager.hideTooltip();
        }
        this.openModals.add(modalId);
        document.body.classList.add('modal-open');
        this._modalHistoryStack = this._modalHistoryStack || [];
        this._modalHistoryStack.push({
            state: window.history.state || null,
            href: window.location.href
        });
        window.history.pushState({ modalOpen: true, modalId }, '');
    }

    /**
     * Quita el modal del Set cuando se cierra manualmente (botón 'x', cancelar o guardar).
     */
    popModalState(modalId) {
        if (this.openModals.has(modalId)) {
            this.openModals.delete(modalId);
            if (this.openModals.size === 0) {
                document.body.classList.remove('modal-open');
            }
            // Restaurar el estado de navegación silenciosamente SIN disparar evento 'popstate'
            if (this._modalHistoryStack && this._modalHistoryStack.length > 0) {
                const prev = this._modalHistoryStack.pop();
                if (window.history.state && window.history.state.modalOpen) {
                    window.history.replaceState(prev.state, '', prev.href);
                }
            } else if (window.history.state && window.history.state.modalOpen) {
                window.history.replaceState(null, '', window.location.href);
            }
        }
    }

    /** Payment returns are notices; entitlement is confirmed by the server webhook. */
    checkPaymentStatus() {
        const params = new URLSearchParams(window.location.search);
        const state = params.get('payment') || params.get('status');
        const notices = {
            success: ['Recibimos el retorno de Mercado Pago. Tu pase se actualizará cuando el servidor confirme la aprobación del pago.', 'Estado del pago'],
            approved: ['Mercado Pago ha devuelto un estado aprobado. El pase se actualizará al recibir la confirmación de la operación.', 'Estado del pago'],
            failure: ['El pago no se pudo completar. Puedes volver a intentarlo desde Pases de acceso.', 'Pago no completado'],
            pending: ['El pago está pendiente de acreditación. El pase se activará cuando Mercado Pago confirme su aprobación.', 'Pago pendiente']
        };
        if (!notices[state]) return;
        params.delete('payment');
        params.delete('status');
        const query = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
        const displayNotice = () => {
            const [message, title] = notices[state];
            if (window.confirmationModal) window.confirmationModal.showAlert(message, title);
            else this.showToast(message, state === 'failure' ? 'error' : 'info', 6500);
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', displayNotice, { once: true });
        else displayNotice();
    }

    /**
     * MÉTODO CENTRALIZADO: Determina si un recurso debería mostrarse como bloqueado para el usuario actual.
     * @param {boolean} isPremium - Si el recurso es premium.
     * @returns {boolean} - true si está bloqueado visualmente por falta de suscripción/vidas.
     */
    isResourceLocked(isPremium) {
        if (!isPremium) return false;

        const token = localStorage.getItem('authToken');
        const userStr = localStorage.getItem('user');
        const user = window.sessionManager?.getUser() || (userStr ? JSON.parse(userStr) : null);

        // Si no hay usuario ni token, está bloqueado (Visitante)
        if (!user && !token) return true;

        if (user) {
            const status = String(user.subscriptionStatus || user.subscription_status || '').toLowerCase();
            const tier = String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase();
            // Si es active (Premium) o admin, NUNCA está bloqueado
            if ((status === 'active' && tier !== 'free') || user.role === 'admin' || tier === 'admin') return false;

            // Freemium / Pending / Expired: Solo bloquear si ya no tiene usos (0 vidas restantes)
            const usage = Number(user.usageCount !== undefined ? user.usageCount : (user.usage_count || 0));
            const limit = Number(user.maxFreeLimit !== undefined ? user.maxFreeLimit : (user.max_free_limit || 10));
            return usage >= limit;
        }

        return true;
    }

    /**
     * Inicia el Modal de Video.
     */
    openVideoModal(url, title) {
        let videoId = '';
        try {
            const urlObj = new URL(url);
            if (urlObj.hostname.includes('youtube.com')) {
                videoId = urlObj.searchParams.get('v');
                // Soporte para URLs de inserción (embed/ID)
                if (!videoId && urlObj.pathname.includes('/embed/')) {
                    videoId = urlObj.pathname.split('/embed/')[1].split('?')[0];
                }
            } else if (urlObj.hostname.includes('youtu.be')) {
                videoId = urlObj.pathname.slice(1).split('?')[0];
            }
        } catch (e) { console.warn('Invalid Video URL'); }

        if (!videoId) {
            window.open(url, '_blank');
            return;
        }

        const modal = document.getElementById('video-player-modal');
        const container = document.getElementById('video-modal-content-area');
        const titleEl = document.getElementById('video-modal-title-text');

        if (modal && container) {
            container.innerHTML = `
                <div class="video-container-responsive">
                    <iframe 
                        src="https://www.youtube.com/embed/${videoId}?autoplay=1&controls=1&rel=0&playsinline=1&fs=1&modestbranding=1" 
                        title="${title || 'Video Hub Academia'}" 
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" 
                        allowfullscreen>
                    </iframe>
                </div>
            `;
            if (titleEl) {
                titleEl.innerText = title || '';
                titleEl.style.display = title ? 'block' : 'none';
            }

            modal.style.display = 'flex';
            this.pushModalState('video-player-modal');

            // ✅ Listener para tecla ESC (con limpieza garantizada al cerrar)
            if (this._videoEscListener) {
                document.removeEventListener('keydown', this._videoEscListener);
            }
            this._videoEscListener = (e) => {
                if (e.key === 'Escape') {
                    this.closeVideoModal();
                }
            };
            document.addEventListener('keydown', this._videoEscListener);

            // OPTIMIZACIÓN MÓVIL: Fullscreen Automático si es posible
            if (window.innerWidth < 768) {
                const videoContainer = container.querySelector('.video-container-responsive');
                if (videoContainer) {
                    try {
                        if (videoContainer.requestFullscreen) videoContainer.requestFullscreen();
                        else if (videoContainer.webkitRequestFullscreen) videoContainer.webkitRequestFullscreen();
                    } catch (e) { }
                }
            }
        }
    }

    closeVideoModal() {
        if (this._videoEscListener) {
            document.removeEventListener('keydown', this._videoEscListener);
            this._videoEscListener = null;
        }
        const modal = document.getElementById('video-player-modal');
        const container = document.getElementById('video-modal-content-area');
        if (modal) {
            modal.style.display = 'none';
            // Limpiar iframe para detener el audio
            if (container) container.innerHTML = '';
            this.popModalState('video-player-modal');
        }
    }

    /**
     * Inyecta el HTML del modal de video si no existe.
     */
    injectVideoModalHTML() {
        if (document.getElementById('video-player-modal')) return;

        const modalHTML = `
            <div id="video-player-modal" class="modal video-modal-overlay" onclick="if(event.target === this) window.uiManager.closeVideoModal()">
                <div class="modal-content video-modal-container">
                    <div class="video-modal-close-wrapper">
                        <button class="modal-close-btn" onclick="window.uiManager.closeVideoModal()">&times;</button>
                    </div>
                    <div class="modal-body" style="overflow: visible; padding: 0;">
                        <div id="video-modal-content-area"></div>
                        <h3 id="video-modal-title-text" class="video-modal-title"></h3>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHTML);
    }

    /**
     * Inicia el Visor de Medios (Universal).
     */
    showMediaViewer(url, title) {
        if (!url) return;

        // LÓGICA SMART ROUTING SENIOR
        const isOurContent = this.isOurResource(url);

        // 1. Si NO es nuestro recurso y no es imagen -> ABRIR EN PESTAÑA NUEVA
        // Pero si ES una imagen, siempre intentamos usar el modal para mejor UX
        if (!isOurContent && !this.isImage(url)) {
            window.open(url, '_blank');
            return;
        }

        // 2. Si es Nuestro Recurso (GCS) -> ABRIR EN EL MODAL (Experiencia Inmersiva)
        const modal = document.getElementById('media-viewer-modal');
        const img = document.getElementById('media-viewer-img');
        const titleEl = document.getElementById('media-viewer-title');
        const downloadBtn = document.getElementById('media-viewer-download');
        const fullLinkBtn = document.getElementById('media-viewer-full-link');
        const body = document.getElementById('media-viewer-body');

        const zoomInBtn = document.getElementById('media-viewer-zoom-in');
        const zoomOutBtn = document.getElementById('media-viewer-zoom-out');
        const zoomResetBtn = document.getElementById('media-viewer-zoom-reset');

        if (modal && body) {
            // USAR RESOLUTOR UNIVERSAL
            const resolvedUrl = window.resolveImageUrl(url);

            // Limpiar visor de restos de iframes anteriores y destruir zoom anterior
            this.destroyImageZoomAndPan();
            if (img) {
                img.style.display = 'none';
                img.style.transform = '';
                img.className = '';
            }
            body.querySelectorAll('iframe, video, audio').forEach(el => el.remove());

            if (titleEl) titleEl.innerText = title || 'Visualizando Recurso';

            // Detección y Renderizado
            if (this.isImage(url)) {
                if (img) {
                    img.referrerPolicy = 'no-referrer';
                    img.src = resolvedUrl;
                    img.style.display = 'block';
                }
                if (zoomInBtn) zoomInBtn.style.display = 'flex';
                if (zoomOutBtn) zoomOutBtn.style.display = 'flex';
                if (zoomResetBtn) zoomResetBtn.style.display = 'flex';

                // Inicializar zoom y pan interactivo
                this.setupImageZoomAndPan(img);
            } else {
                if (zoomInBtn) zoomInBtn.style.display = 'none';
                if (zoomOutBtn) zoomOutBtn.style.display = 'none';
                if (zoomResetBtn) zoomResetBtn.style.display = 'none';

                if (this.isVideo(url)) {
                    const video = document.createElement('video');
                    video.controls = true;
                    video.src = resolvedUrl;
                    body.appendChild(video);
                } else if (this.isPDF(url)) {
                    const iframe = document.createElement('iframe');
                    iframe.src = resolvedUrl;
                    iframe.style.backgroundColor = '#fff'; // Evitar transparencias
                    body.appendChild(iframe);
                } else if (this.isOffice(url)) {
                    const iframe = document.createElement('iframe');
                    const absoluteUrl = resolvedUrl.startsWith('http') ? resolvedUrl : `${window.location.origin}${resolvedUrl}`;
                    iframe.src = `https://docs.google.com/viewer?url=${encodeURIComponent(absoluteUrl)}&embedded=true`;
                    body.appendChild(iframe);
                } else {
                    window.open(resolvedUrl, '_blank');
                    return;
                }
            }

            if (fullLinkBtn) {
                fullLinkBtn.href = resolvedUrl;
            }

            if (downloadBtn) {
                downloadBtn.onclick = () => {
                    if (this.isOurResource(url)) {
                        const downloadUrl = resolvedUrl + (resolvedUrl.includes('?') ? '&' : '?') + 'download=true';
                        window.open(downloadUrl, '_blank');
                    } else {
                        window.open(resolvedUrl, '_blank');
                    }
                };
            }

            // Experiencia Inmersiva: Ocultar scroll, Chat y Botones Flotantes
            document.body.style.overflow = 'hidden';

            const chatContainer = document.getElementById('chatbot-container');
            const chatToggle = document.getElementById('chatbot-toggle');

            if (chatContainer) chatContainer.style.visibility = 'hidden';
            if (chatToggle) chatToggle.style.visibility = 'hidden';

            modal.style.display = 'flex';
            this.pushModalState('media-viewer-modal');
        } else {
            window.open(url, '_blank');
        }
    }

    closeMediaViewer() {
        const modal = document.getElementById('media-viewer-modal');
        const body = document.getElementById('media-viewer-body');
        if (modal) {
            modal.style.display = 'none';
            
            // Destruir controladores de zoom/pan
            this.destroyImageZoomAndPan();

            if (body) {
                body.querySelectorAll('iframe, video, audio').forEach(el => el.remove());
                const img = document.getElementById('media-viewer-img');
                if (img) {
                    img.src = '';
                    img.style.display = 'none';
                    img.style.transform = '';
                    img.className = '';
                }
            }

            // Restaurar visuales inmersivos
            document.body.style.overflow = '';

            const chatContainer = document.getElementById('chatbot-container');
            const chatToggle = document.getElementById('chatbot-toggle');

            if (chatContainer) chatContainer.style.visibility = '';
            if (chatToggle) chatToggle.style.visibility = '';

            this.popModalState('media-viewer-modal');
        }
    }

    setupImageZoomAndPan(img) {
        if (!img) return;

        this.zoomState = {
            scale: 1,
            x: 0,
            y: 0,
            isDragging: false,
            startX: 0,
            startY: 0,
            lastTouchDist: 0
        };

        const updateTransform = () => {
            img.style.transform = `translate(${this.zoomState.x}px, ${this.zoomState.y}px) scale(${this.zoomState.scale})`;
            if (this.zoomState.scale > 1) {
                img.classList.add('zoom-active');
            } else {
                img.classList.remove('zoom-active');
            }
        };

        const resetZoom = () => {
            this.zoomState.scale = 1;
            this.zoomState.x = 0;
            this.zoomState.y = 0;
            img.style.transition = 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
            updateTransform();
        };

        // Botón Zoom In
        const zoomInBtn = document.getElementById('media-viewer-zoom-in');
        if (zoomInBtn) {
            zoomInBtn.onclick = () => {
                this.zoomState.scale = Math.min(this.zoomState.scale * 1.5, 6);
                img.style.transition = 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
                updateTransform();
            };
        }

        // Botón Zoom Out
        const zoomOutBtn = document.getElementById('media-viewer-zoom-out');
        if (zoomOutBtn) {
            zoomOutBtn.onclick = () => {
                this.zoomState.scale = Math.max(this.zoomState.scale / 1.5, 1);
                if (this.zoomState.scale === 1) {
                    resetZoom();
                } else {
                    img.style.transition = 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
                    updateTransform();
                }
            };
        }

        // Botón Zoom Reset
        const zoomResetBtn = document.getElementById('media-viewer-zoom-reset');
        if (zoomResetBtn) {
            zoomResetBtn.onclick = resetZoom;
        }

        // Drag / Pan con el Mouse
        const onMouseDown = (e) => {
            if (this.zoomState.scale <= 1) return;
            e.preventDefault();
            this.zoomState.isDragging = true;
            this.zoomState.startX = e.clientX - this.zoomState.x;
            this.zoomState.startY = e.clientY - this.zoomState.y;
            img.style.transition = 'none';
        };

        const onMouseMove = (e) => {
            if (!this.zoomState.isDragging) return;
            e.preventDefault();
            this.zoomState.x = e.clientX - this.zoomState.startX;
            this.zoomState.y = e.clientY - this.zoomState.startY;
            updateTransform();
        };

        const onMouseUp = () => {
            this.zoomState.isDragging = false;
            img.style.transition = 'transform 0.1s ease-out';
        };

        img.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);

        // Zoom con la Rueda (Wheel)
        const onWheel = (e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 1.2 : 0.8;
            this.zoomState.scale = Math.max(1, Math.min(this.zoomState.scale * delta, 6));

            if (this.zoomState.scale === 1) {
                this.zoomState.x = 0;
                this.zoomState.y = 0;
            }
            img.style.transition = 'transform 0.15s cubic-bezier(0.16, 1, 0.3, 1)';
            updateTransform();
        };
        img.addEventListener('wheel', onWheel);

        // Doble Clic para Zoom Rápido
        const onDblClick = () => {
            if (this.zoomState.scale > 1) {
                resetZoom();
            } else {
                this.zoomState.scale = 2.5;
                img.style.transition = 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
                updateTransform();
            }
        };
        img.addEventListener('dblclick', onDblClick);

        // Soporte Táctil (Pinch-to-zoom y Arrastre en Móviles)
        const onTouchStart = (e) => {
            if (e.touches.length === 1 && this.zoomState.scale > 1) {
                this.zoomState.isDragging = true;
                this.zoomState.startX = e.touches[0].clientX - this.zoomState.x;
                this.zoomState.startY = e.touches[0].clientY - this.zoomState.y;
                img.style.transition = 'none';
            } else if (e.touches.length === 2) {
                this.zoomState.isDragging = false;
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                this.zoomState.lastTouchDist = dist;
            }
        };

        const onTouchMove = (e) => {
            if (this.zoomState.isDragging && e.touches.length === 1) {
                e.preventDefault();
                this.zoomState.x = e.touches[0].clientX - this.zoomState.startX;
                this.zoomState.y = e.touches[0].clientY - this.zoomState.startY;
                updateTransform();
            } else if (e.touches.length === 2) {
                e.preventDefault();
                const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                const factor = dist / this.zoomState.lastTouchDist;
                this.zoomState.lastTouchDist = dist;

                this.zoomState.scale = Math.max(1, Math.min(this.zoomState.scale * factor, 6));
                if (this.zoomState.scale === 1) {
                    this.zoomState.x = 0;
                    this.zoomState.y = 0;
                }
                img.style.transition = 'none';
                updateTransform();
            }
        };

        const onTouchEnd = () => {
            this.zoomState.isDragging = false;
            img.style.transition = 'transform 0.15s ease-out';
        };

        img.addEventListener('touchstart', onTouchStart);
        img.addEventListener('touchmove', onTouchMove, { passive: false });
        img.addEventListener('touchend', onTouchEnd);

        // Guardar destructora de eventos
        this._zoomCleanup = () => {
            img.removeEventListener('mousedown', onMouseDown);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
            img.removeEventListener('wheel', onWheel);
            img.removeEventListener('dblclick', onDblClick);
            img.removeEventListener('touchstart', onTouchStart);
            img.removeEventListener('touchmove', onTouchMove);
            img.removeEventListener('touchend', onTouchEnd);
        };
    }

    destroyImageZoomAndPan() {
        if (typeof this._zoomCleanup === 'function') {
            this._zoomCleanup();
            this._zoomCleanup = null;
        }
        this.zoomState = null;
    }

    injectMediaViewerHTML() {
        if (document.getElementById('media-viewer-modal')) return;

        const modalHTML = `
            <div id="media-viewer-modal" class="modal media-viewer-overlay" onclick="if(event.target === this) window.uiManager.closeMediaViewer()">
                <div class="media-viewer-container">
                    <div class="media-viewer-header">
                        <span id="media-viewer-title" class="media-viewer-title-text">Visualizando Recurso</span>
                        <div class="media-viewer-actions">
                            <button id="media-viewer-zoom-in" class="media-btn-action" title="Acercar"><i class="fas fa-search-plus"></i></button>
                            <button id="media-viewer-zoom-out" class="media-btn-action" title="Alejar"><i class="fas fa-search-minus"></i></button>
                            <button id="media-viewer-zoom-reset" class="media-btn-action" title="Restaurar zoom"><i class="fas fa-sync-alt"></i></button>
                            <a id="media-viewer-full-link" href="#" target="_blank" class="media-btn-download" title="Ver original"><i class="fas fa-external-link-alt"></i></a>
                            <button id="media-viewer-download" class="media-btn-download" title="Descargar"><i class="fas fa-download"></i></button>
                            <button class="media-btn-close" onclick="window.uiManager.closeMediaViewer()">&times;</button>
                        </div>
                    </div>
                    <div id="media-viewer-body" class="media-viewer-body">
                        <img id="media-viewer-img" src="" alt="Recurso">
                        <div id="media-viewer-loader" class="media-loader" style="display:none;">
                            <i class="fas fa-circle-notch fa-spin"></i> Cargando documento...
                        </div>
                    </div>
                </div>
            </div>
`;
        document.body.insertAdjacentHTML('beforeend', modalHTML);
    }

    isImage(url) {
        if (!url) return false;
        const cleanUrl = url.split('?')[0].toLowerCase();
        // Extensiones estándar
        if (/\.(png|jpe?g|webp|gif|svg)$/i.test(cleanUrl)) return true;
        // ✅ MEJORA: Detectar imágenes servidas por nuestra API (GCS/AI/Thumbnails)
        if (url.includes('/api/media/gcs') || 
            url.includes('/api/media/explanation') || 
            url.includes('/api/admin/upload-editor') ||
            url.includes('thumbnails/')) return true;
        return false;
    }

    isPDF(url) {
        if (!url) return false;
        return url.split('?')[0].toLowerCase().endsWith('.pdf');
    }

    isVideo(url) {
        if (!url) return false;
        const clean = url.split('?')[0].toLowerCase();
        return /\.(mp4|webm|mov)$/i.test(clean);
    }

    isOffice(url) {
        if (!url) return false;
        const clean = url.split('?')[0].toLowerCase();
        return /\.(docx?|pptx?|xlsx?)$/i.test(clean);
    }

    isOurResource(url) {
        if (!url) return false;
        // Si es una ruta relativa o contiene thumbnails, es nuestro
        if (!url.startsWith('http') || url.includes('thumbnails/')) return true;
        // Detectar si es una URL servida por nuestro proxy o dominio
        const domain = window.location.hostname;
        if (url.includes(domain) ||
            url.includes('/api/media/gcs') ||
            url.includes('/api/media/explanation')) return true;
        return false;
    }

    /**
     * Valida límites para acciones (Simulador, Tutor IA, Flashcards, Diagnóstico).
     * Soporta validateFreemiumAction(event, actionType) y validateFreemiumAction(actionType).
     * Retorna FALSE si el usuario está bloqueado, TRUE si puede proceder.
     */
    validateFreemiumAction(event, type = 'arena') {
        if (typeof event === 'string') {
            type = event;
            event = null;
        }
        if (!window.sessionManager) return true;
        const user = window.sessionManager.getUser();

        // Si no hay usuario, dejamos pasar (el checkAuth posterior lo atrapará)
        if (!user) return true;

        const userTier = String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase().trim();
        const userStatus = String(user.subscriptionStatus || user.subscription_status || 'pending').toLowerCase().trim();
        const isAdmin = user.role === 'admin' || userTier === 'admin';
        if (isAdmin) return true;

        const isPaidActive = (userTier === 'basic' || userTier === 'advanced' || userTier === 'premium') && userStatus === 'active';
        const usageCount = Number(user.usageCount !== undefined ? user.usageCount : (user.usage_count || 0));
        const maxFreeLimit = Number(user.maxFreeLimit !== undefined ? user.maxFreeLimit : (user.max_free_limit || 10));
        const dailySimUsage = Number(user.dailySimulatorUsage !== undefined ? user.dailySimulatorUsage : (user.daily_simulator_usage || 0));
        const limits = user.limits || {};
        const action = String(type || 'arena').toLowerCase().trim();

        const blockWithReason = (reason) => {
            if (event && typeof event.preventDefault === 'function') {
                event.preventDefault();
                event.stopPropagation();
            }
            this.showPaywallModal(null, reason);
            return false;
        };

        // 1. Usuarios FREE / PENDING / EXPIRED
        if (!isPaidActive) {
            // Simulacro rápido (10 preguntas): cuota diaria independiente (5/día), NO consume créditos mensuales
            if (action === 'simulator' || action === 'simulator_daily') {
                const freeSimLimit = Number(limits.simulator !== undefined ? limits.simulator : 5);
                if (dailySimUsage >= freeSimLimit) {
                    return blockWithReason('simulator_daily');
                }
                return true;
            }

            // Funcionalidades exclusivas de pase activo
            if (action === 'simulator_mode') return blockWithReason('simulator_mode');
            if (action === 'history_locked') return blockWithReason('history_locked');
            if (action === 'diagnostic' || action === 'diagnostic_locked') return blockWithReason('diagnostic_locked');
            if (action === 'chat_rag' || action === 'flashcards_image' || action === 'batch_import') {
                return blockWithReason(action);
            }

            // Tutor IA, Flashcards y Clonación: consumen los 10 créditos mensuales (usage_count)
            if (usageCount >= maxFreeLimit) {
                return blockWithReason('free_lives');
            }
            return true;
        }

        // 2. Usuarios con PASE ACTIVO (Básico / Avanzado)
        if (action === 'simulator' || action === 'simulator_daily' || action === 'diagnostic') {
            const simLimit = Number(limits.simulator !== undefined ? limits.simulator : (userTier === 'basic' ? 15 : 50));
            if (dailySimUsage >= simLimit) {
                return blockWithReason('simulator_daily');
            }
        } else if (action === 'chat_standard' || action === 'chat' || action === 'flashcard_tutor' || action === 'quiz_tutor') {
            const dailyAiUsage = Number(user.dailyAiUsage !== undefined ? user.dailyAiUsage : (user.daily_ai_usage || 0));
            const aiLimit = Number(limits.chat_standard !== undefined ? limits.chat_standard : (userTier === 'basic' ? 50 : 100));
            if (dailyAiUsage >= aiLimit) {
                return blockWithReason('chat_standard');
            }
        } else if ((action === 'chat_rag' || action === 'flashcards_image') && userTier === 'basic') {
            return blockWithReason(action);
        }

        return true;
    }

    /**
     * Resuelve de forma centralizada la configuración de copia y CTA del modal de paywall/cuota.
     * @param {string} reason - Clave de motivo (simulator_daily, simulator_mode, history_locked, diagnostic_locked, free_lives, credits, chat_standard, chat_rag, flashcards_image, batch_import, daily_limit, etc.)
     * @param {string} effectiveTier - Tier efectivo ('free' | 'basic' | 'advanced' | 'admin')
     * @param {string|null} customMsg - Mensaje opcional específico del backend/caller
     */
    _resolvePaywallConfig(reason = 'free_lives', effectiveTier = 'free', customMsg = null) {
        const tier = String(effectiveTier || 'free').toLowerCase().trim();
        const isAdvancedOrAdmin = tier === 'advanced' || tier === 'admin';
        const isBasic = tier === 'basic';
        const key = String(reason || 'free_lives').toLowerCase().trim();

        const upgradeCta = isBasic ? 'Mejorar a Avanzado' : 'Ver pases de estudio';

        const freeLivesConfig = () => ({
            badgeIcon: 'fa-bolt',
            badgeText: 'Créditos mensuales',
            title: 'Créditos de prueba agotados',
            message: customMsg || 'Usaste tus 10 créditos mensuales para Tutor IA y Flashcards; se renuevan cada 30 días o puedes activar un pase.',
            features: [
                '50 a 100 consultas diarias al Tutor IA',
                'Flashcards ilimitadas, Modo Estudio y Simulacro Real'
            ],
            btnText: 'Ver pases de estudio',
            btnUrl: '/pricing'
        });

        // 1. Límite diario de simulacros
        if (key === 'simulator_daily' || key === 'simulator') {
            if (isBasic) {
                return {
                    badgeIcon: 'fa-rocket',
                    badgeText: 'Pase Avanzado',
                    title: 'Límite diario de simulacros',
                    message: customMsg || 'Completaste tus 15 simulacros de hoy en el Pase Básico. Mejora a Avanzado para subir a 50 diarios.',
                    features: [
                        'Hasta 50 simulacros diarios',
                        'Diagnóstico IA y 25 consultas RAG al día'
                    ],
                    btnText: 'Mejorar a Avanzado',
                    btnUrl: '/pricing'
                };
            }
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota diaria',
                    title: 'Cuota diaria de simulacros completada',
                    message: customMsg || 'Alcanzaste los 50 simulacros de hoy en tu Pase Avanzado. Tu cuota se restablece mañana.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            return {
                badgeIcon: 'fa-stopwatch',
                badgeText: 'Simulacros rápidos',
                title: 'Límite de 5 simulacros hoy',
                message: customMsg || 'Completaste tus 5 simulacros rápidos gratuitos de hoy. Vuelve mañana o activa un pase para practicar 15 a 50 diarios y guardar tu historial.',
                features: [
                    '15 a 50 simulacros diarios en todos los modos',
                    'Historial de puntajes y evolución guardados'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 2. Modos Estudio (20q) y Simulacro Real (60q)
        if (key === 'simulator_mode') {
            return {
                badgeIcon: 'fa-lock',
                badgeText: 'Pase de estudio',
                title: 'Modos Estudio y Simulacro Real',
                message: customMsg || 'El Modo Estudio (20 preguntas) y el Simulacro Real (60 preguntas) requieren un pase activo.',
                features: [
                    'Modo Estudio con retroalimentación guiada',
                    'Simulacro Real cronometrado con historial guardado'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 3. Historial y curvas de evolución
        if (key === 'history_locked') {
            return {
                badgeIcon: 'fa-chart-line',
                badgeText: 'Historial en la nube',
                title: 'Guarda tu historial y evolución',
                message: customMsg || 'Guardar tus puntajes, historial de intentos y curvas de evolución requiere un pase activo.',
                features: [
                    'Registro permanente de todos tus simulacros',
                    'Evolución de puntaje y dominio por área'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 4. Diagnóstico cognitivo IA
        if (key === 'diagnostic_locked' || key === 'diagnostic') {
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota diaria',
                    title: 'Cuota diaria de diagnóstico completada',
                    message: customMsg || 'Completaste tu cuota diaria de consultas IA. Se restablecerá automáticamente mañana.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            if (isBasic) {
                return {
                    badgeIcon: 'fa-brain',
                    badgeText: 'Pase Avanzado',
                    title: 'Diagnóstico IA en Pase Avanzado',
                    message: customMsg || 'El diagnóstico cognitivo con IA está incluido en el Pase Avanzado.',
                    features: [
                        'Análisis IA de tus patrones de error',
                        '25 consultas RAG diarias y 50 simulacros al día'
                    ],
                    btnText: 'Mejorar a Avanzado',
                    btnUrl: '/pricing'
                };
            }
            return {
                badgeIcon: 'fa-brain',
                badgeText: 'Diagnóstico IA',
                title: 'Diagnóstico cognitivo con pase activo',
                message: customMsg || 'El Diagnóstico IA requiere un pase activo con historial guardado.',
                features: [
                    'Historial guardado de tus simulacros',
                    'Detección IA de temas prioritarios a reforzar'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 5. Créditos mensuales gratuitos agotados (Tutor IA & Flashcards)
        if (key === 'free_lives' || key === 'credits') {
            return freeLivesConfig();
        }

        // 6. Tutor IA estándar
        if (key === 'chat_standard' || key === 'chat' || key === 'quiz_tutor' || key === 'flashcard_tutor') {
            if (isBasic) {
                return {
                    badgeIcon: 'fa-rocket',
                    badgeText: 'Pase Avanzado',
                    title: 'Límite diario del Tutor IA',
                    message: customMsg || 'Completaste tus 50 consultas diarias del Pase Básico. Mejora a Avanzado para tener 100 consultas y contexto RAG.',
                    features: [
                        '100 consultas diarias al Tutor IA',
                        'Hasta 25 consultas diarias con normativa oficial (RAG)'
                    ],
                    btnText: 'Mejorar a Avanzado',
                    btnUrl: '/pricing'
                };
            }
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota diaria',
                    title: 'Cuota diaria del Tutor IA completada',
                    message: customMsg || 'Completaste tus 100 consultas diarias al Tutor IA. Tu cuota se restablece mañana.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            return freeLivesConfig();
        }

        // 7. Consultas RAG especializadas
        if (key === 'chat_rag') {
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota RAG diaria',
                    title: 'Cuota diaria RAG completada',
                    message: customMsg || 'Usaste tus 25 consultas RAG de hoy; puedes continuar con el Tutor IA estándar hasta tu cuota diaria.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            return {
                badgeIcon: 'fa-book-open',
                badgeText: 'Pase Avanzado',
                title: 'Consultas RAG en Pase Avanzado',
                message: customMsg || 'Las consultas con contexto normativo oficial (25/día) son exclusivas del Pase Avanzado.',
                features: [
                    '25 consultas RAG diarias sobre normativa oficial',
                    '100 consultas diarias al Tutor IA'
                ],
                btnText: upgradeCta,
                btnUrl: '/pricing'
            };
        }

        // 8. Imágenes en flashcards
        if (key === 'flashcards_image') {
            return {
                badgeIcon: 'fa-image',
                badgeText: 'Pase Avanzado',
                title: 'Imágenes en flashcards',
                message: customMsg || 'Adjuntar imágenes a tus flashcards es exclusivo del Pase Avanzado.',
                features: [
                    'Imágenes en anverso y reverso',
                    'Hasta 10 importaciones Excel al día'
                ],
                btnText: upgradeCta,
                btnUrl: '/pricing'
            };
        }

        // 9. Carga masiva Excel
        if (key === 'batch_import') {
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota diaria',
                    title: 'Límite diario de importaciones',
                    message: customMsg || 'Completaste tus 10 importaciones Excel de hoy. Tu cuota se restablece mañana.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            if (isBasic) {
                return {
                    badgeIcon: 'fa-file-excel',
                    badgeText: 'Pase Avanzado',
                    title: 'Límite diario de importaciones',
                    message: customMsg || 'Completaste tus 3 importaciones Excel de hoy en el Pase Básico. Mejora a Avanzado para subir hasta 10 al día.',
                    features: [
                        'Hasta 10 importaciones Excel diarias',
                        'Imágenes en flashcards incluidas'
                    ],
                    btnText: 'Mejorar a Avanzado',
                    btnUrl: '/pricing'
                };
            }
            return {
                badgeIcon: 'fa-file-excel',
                badgeText: 'Pase de estudio',
                title: 'Importación masiva desde Excel',
                message: customMsg || 'La carga masiva de flashcards desde Excel requiere un pase activo.',
                features: [
                    '3 a 10 importaciones Excel diarias',
                    'Hasta 100 tarjetas por archivo'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 10. Límite diario genérico
        if (key === 'daily_limit') {
            if (isBasic) {
                return {
                    badgeIcon: 'fa-rocket',
                    badgeText: 'Pase Avanzado',
                    title: 'Límite diario alcanzado',
                    message: customMsg || 'Completaste tu cuota diaria del Pase Básico. Mejora a Avanzado para ampliar tus límites.',
                    features: [
                        '50 simulacros y 100 consultas IA al día',
                        '25 consultas RAG y 10 importaciones Excel diarias'
                    ],
                    btnText: 'Mejorar a Avanzado',
                    btnUrl: '/pricing'
                };
            }
            if (isAdvancedOrAdmin) {
                return {
                    badgeIcon: 'fa-check-circle',
                    badgeText: 'Cuota diaria',
                    title: 'Cuota diaria completada',
                    message: customMsg || 'Completaste tu cuota diaria del Pase Avanzado. Se restablecerá mañana.',
                    features: [],
                    btnText: 'Entendido',
                    btnUrl: null
                };
            }
            return {
                badgeIcon: 'fa-clock',
                badgeText: 'Cuota diaria',
                title: 'Límite diario alcanzado',
                message: customMsg || 'Alcanzaste el límite diario de tu cuenta gratuita. Vuelve mañana o activa un pase para ampliar tu cuota.',
                features: [
                    'Cuotas diarias ampliadas en toda la suite',
                    'Historial y modos completos desbloqueados'
                ],
                btnText: 'Ver pases de estudio',
                btnUrl: '/pricing'
            };
        }

        // 11. Flashcards / clonación / estudio (alias retrocompatibles)
        if (key === 'flashcards' || key === 'monthly_flashcards' || key === 'study' || key === 'clone') {
            if (isBasic) {
                return this._resolvePaywallConfig('flashcards_image', tier, customMsg);
            }
            if (isAdvancedOrAdmin) {
                return this._resolvePaywallConfig('daily_limit', tier, customMsg);
            }
            return freeLivesConfig();
        }

        // Fallback genérico según tier efectivo
        if (isBasic) return this._resolvePaywallConfig('daily_limit', tier, customMsg);
        if (isAdvancedOrAdmin) return this._resolvePaywallConfig('daily_limit', tier, customMsg);
        return freeLivesConfig();
    }

    showPaywallModal(customMsg = null, reason = 'free_lives') {
        const modalId = 'paywall-modal';
        let modal = document.getElementById(modalId);

        // Detección segura de tier efectivo (solo active cuenta como Basic/Advanced)
        let effectiveTier = 'free';
        try {
            const user = window.sessionManager?.getUser();
            if (user) {
                const rawTier = String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase().trim();
                const rawStatus = String(user.subscriptionStatus || user.subscription_status || 'pending').toLowerCase().trim();
                if (user.role === 'admin' || rawTier === 'admin') {
                    effectiveTier = 'admin';
                } else if (rawStatus === 'active' && (rawTier === 'basic' || rawTier === 'advanced')) {
                    effectiveTier = rawTier;
                }
            }
        } catch (e) { }

        const config = this._resolvePaywallConfig(reason, effectiveTier, customMsg);
        const features = Array.isArray(config.features) ? config.features : [];
        const featuresHTML = features.map(text => `
            <div class="paywall-feature-item">
                <i class="fas fa-check-circle paywall-feature-icon" aria-hidden="true"></i>
                <span>${this._escapeHtml(text)}</span>
            </div>
        `).join('');

        const hasUpgradeCta = Boolean(config.btnUrl);
        const secondaryBtnText = 'Ahora no';

        if (!modal) {
            const modalHTML = `
            <div id="${modalId}" class="auth-prompt-modal paywall-overlay" role="dialog" aria-modal="true" aria-labelledby="${modalId}-title" style="display:flex;">
                <div class="modal-content paywall-modal-content">
                    <div class="paywall-header">
                        <div class="paywall-header-top">
                            <span class="paywall-badge">
                                <i id="${modalId}-badge-icon" class="fas ${config.badgeIcon}" aria-hidden="true"></i>
                                <span id="${modalId}-badge-text">${this._escapeHtml(config.badgeText)}</span>
                            </span>
                            <button type="button" class="modal-close-btn" onclick="window.uiManager.closePaywallModal('${modalId}')" aria-label="Cerrar modal">&times;</button>
                        </div>
                        <h2 id="${modalId}-title" class="paywall-title">${this._escapeHtml(config.title)}</h2>
                    </div>
                    <div class="paywall-body">
                        <p id="${modalId}-text" class="paywall-description">${this._escapeHtml(config.message)}</p>
                        <div id="${modalId}-features" class="paywall-features-list"${features.length ? '' : ' style="display:none;"'}>
                            ${featuresHTML}
                        </div>
                    </div>
                    <div class="paywall-footer">
                        <button type="button" id="${modalId}-btn" class="btn-paywall-primary">
                            <span id="${modalId}-btn-text">${this._escapeHtml(config.btnText)}</span>
                            <i id="${modalId}-btn-icon" class="fas fa-arrow-right" aria-hidden="true"${hasUpgradeCta ? '' : ' style="display:none;"'}></i>
                        </button>
                        <button type="button" id="${modalId}-secondary-btn" class="btn-paywall-secondary" style="${hasUpgradeCta ? '' : 'display:none;'}" onclick="window.uiManager.closePaywallModal('${modalId}')">
                            ${secondaryBtnText}
                        </button>
                    </div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', modalHTML);
            modal = document.getElementById(modalId);

            if (modal) {
                modal.addEventListener('click', (e) => {
                    if (e.target === modal) this.closePaywallModal(modalId);
                });
            }
        } else {
            const titleEl = document.getElementById(`${modalId}-title`);
            const textEl = document.getElementById(`${modalId}-text`);
            const badgeTextEl = document.getElementById(`${modalId}-badge-text`);
            const badgeIconEl = document.getElementById(`${modalId}-badge-icon`);
            const btnTextEl = document.getElementById(`${modalId}-btn-text`);
            const btnIconEl = document.getElementById(`${modalId}-btn-icon`);
            const secondaryBtnEl = document.getElementById(`${modalId}-secondary-btn`);
            const featuresEl = document.getElementById(`${modalId}-features`);

            if (titleEl) titleEl.textContent = config.title;
            if (textEl) textEl.textContent = config.message;
            if (badgeTextEl) badgeTextEl.textContent = config.badgeText;
            if (badgeIconEl) badgeIconEl.className = `fas ${config.badgeIcon}`;
            if (btnTextEl) btnTextEl.textContent = config.btnText;
            if (btnIconEl) btnIconEl.style.display = hasUpgradeCta ? '' : 'none';
            if (secondaryBtnEl) {
                secondaryBtnEl.textContent = secondaryBtnText;
                secondaryBtnEl.style.display = hasUpgradeCta ? '' : 'none';
            }
            if (featuresEl) {
                featuresEl.innerHTML = featuresHTML;
                featuresEl.style.display = features.length ? '' : 'none';
            }

            modal.style.display = 'flex';
        }

        const btnEl = document.getElementById(`${modalId}-btn`);
        if (btnEl) {
            btnEl.onclick = hasUpgradeCta
                ? () => { window.location.href = config.btnUrl; }
                : () => this.closePaywallModal(modalId);
        }

        this._bindModalEscape(modal, () => this.closePaywallModal(modalId));
        this.pushModalState(modalId);
    }

    /**
     * Vincula la tecla Escape a un modal sin acumular listeners duplicados.
     */
    _bindModalEscape(modal, onClose) {
        if (!modal || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        this._unbindModalEscape(modal);
        const handler = (e) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        modal._escHandler = handler;
        document.addEventListener('keydown', handler);
    }

    /**
     * Limpia el listener de tecla Escape asociado a un modal.
     */
    _unbindModalEscape(modal) {
        if (modal && modal._escHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('keydown', modal._escHandler);
            modal._escHandler = null;
        }
    }

    /**
     * Cierra el modal de Paywall de forma segura revirtiendo el historial.
     */
    closePaywallModal(modalId = 'paywall-modal') {
        this.popModalState(modalId);
        const modal = document.getElementById(modalId);
        if (modal) {
            this._unbindModalEscape(modal);
            modal.classList?.remove('active', 'visible', 'open');
            modal.style.display = 'none';
        }
    }


    /**
     * Verifica si el usuario está logueado. Si sí, ejecuta el callback.
     * Si no, muestra el modal de registro.
     * @param {Function} callback - La acción a ejecutar si el usuario está autenticado.
     */
    checkAuthAndExecute(callback) {
        if (window.sessionManager && window.sessionManager.isLoggedIn()) {
            callback();
        } else {
            this.showAuthPromptModal();
        }
    }

    /**
     * Aplica textos contextuales a la modal de acceso de visitantes sin duplicar markup.
     * @param {string} context
     */
    _applyAuthPromptCopy(context = 'default') {
        const copyMap = {
            default: {
                eyebrow: 'Tu cuenta en Hub Academia',
                title: 'Tu estudio, en un solo lugar.',
                desc: 'Accede para dar continuidad a tu práctica y conservar lo que aprendes.'
            },
            diagnostic: {
                eyebrow: 'Diagnóstico Inteligente por IA',
                title: 'Descubre qué temas frenan tu puntaje.',
                desc: 'Inicia sesión y activa un pase para guardar tus simulacros y analizar tus patrones de error con IA.'
            }
        };
        const selected = copyMap[context] || copyMap.default;
        const eyebrowEl = document.getElementById('auth-prompt-eyebrow');
        const titleEl = document.getElementById('auth-prompt-title');
        const descEl = document.getElementById('auth-prompt-desc');

        if (eyebrowEl) eyebrowEl.textContent = selected.eyebrow;
        if (titleEl) titleEl.textContent = selected.title;
        if (descEl) descEl.textContent = selected.desc;
    }

    /**
     * Muestra el modal de restricción "Soft Block".
     * @param {Function|Object|null} onCloseOrOptions - Callback onClose o { context, onClose }.
     * @param {Object|null} extraOptions - Opciones adicionales ({ context, onClose }).
     */
    showAuthPromptModal(onCloseOrOptions = null, extraOptions = null) {
        const isOptsObj = Boolean(onCloseOrOptions && typeof onCloseOrOptions === 'object');
        const options = isOptsObj ? onCloseOrOptions : (extraOptions || {});
        const onClose = typeof onCloseOrOptions === 'function' ? onCloseOrOptions : options.onClose;

        if (typeof onClose === 'function') {
            this._authModalOnClose = onClose;
        }
        this.injectModalHTML();
        this._applyAuthPromptCopy(options.context || 'default');
        const modal = document.getElementById(this.modalId);
        if (modal) {
            modal.style.display = 'flex';
            this._bindModalEscape(modal, () => this.hideAuthPromptModal());
            this.pushModalState(this.modalId);
        } else {
            console.error('Auth Modal not found in DOM');
        }
    }

    /**
     * Oculta el modal.
     */
    hideAuthPromptModal() {
        const modal = document.getElementById(this.modalId);
        if (modal) {
            this._unbindModalEscape(modal);
            modal.classList?.remove('active', 'visible', 'open');
            modal.style.display = 'none';
            this.popModalState(this.modalId);
        }
        if (typeof this._authModalOnClose === 'function') {
            const cb = this._authModalOnClose;
            this._authModalOnClose = null;
            cb();
        }
    }

    /**
     * Inyecta el HTML del modal en el body si no existe.
     * Esto evita tener que modificar todos los archivos HTML manualmente.
     */
    /**
     * Inyecta el HTML de la modal de captura de visitantes (Join Modal)
     * ✅ MEJORA PREMIUM: Glastomorfismo y Auth Directo
     */
    injectModalHTML() {
        if (typeof window !== 'undefined' && window.location) {
            const path = window.location.pathname || '';
            if (path.startsWith('/admin')) {
                return;
            }
        }
        if (document.getElementById(this.modalId)) return;

        const modalHTML = `
            <div id="${this.modalId}" class="auth-prompt-modal" role="dialog" aria-modal="true" aria-labelledby="auth-prompt-title">
                <div class="modal-content access-modal-content">
                    <div class="modal-header access-modal-header"><div><p id="auth-prompt-eyebrow" class="access-modal-eyebrow">Tu cuenta en Hub Academia</p><h2 id="auth-prompt-title">Tu estudio, en un solo lugar.</h2></div><button type="button" class="modal-close-btn" aria-label="Cerrar" onclick="window.uiManager.hideAuthPromptModal()">×</button></div>
                    <div class="modal-body access-modal-body"><p id="auth-prompt-desc">Accede para dar continuidad a tu práctica y conservar lo que aprendes.</p><ul class="access-benefits"><li><i class="fas fa-chart-line" aria-hidden="true"></i><div><strong>Tu progreso a la vista</strong><span>Revisa tus simulacros y resultados.</span></div></li><li><i class="far fa-comment" aria-hidden="true"></i><div><strong>Aprende con el Tutor IA</strong><span>Profundiza en las respuestas de tus sesiones.</span></div></li><li><i class="far fa-bookmark" aria-hidden="true"></i><div><strong>Conserva tus ideas</strong><span>Reúne explicaciones y apuntes en tus Notas.</span></div></li></ul></div>
                    <div class="modal-footer"><button type="button" class="btn-primary" onclick="window.triggerGoogleLogin(this)"><i class="fab fa-google" aria-hidden="true"></i> Continuar con Google</button><a href="/login" rel="nofollow" class="btn-secondary">Otras formas de acceso</a></div>
                </div>
            </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHTML);

        const modalEl = document.getElementById(this.modalId);
        if (modalEl && !modalEl._hasBackdropListener) {
            modalEl._hasBackdropListener = true;
            modalEl.addEventListener('click', (e) => {
                if (e.target === modalEl) {
                    this.hideAuthPromptModal();
                }
            });
        }
    }

    /**
     * Inyecta el HTML de la barra de estado Freemium.
     */
    injectFreemiumStatusBar() {
        if (document.getElementById('freemium-status-bar')) return;

        const barHTML = `
<div id="freemium-status-bar" class="freemium-status-bar" hidden aria-label="Cuotas del plan gratuito" title="Créditos mensuales para Tutor IA y Flashcards · Hasta 5 simulacros rápidos gratis al día">
                <div class="status-content">
                    <span class="probation-text"><span>Simulacros<span class="hide-mobile"> rápidos</span>:</span><span id="free-sim-usage-count">0/5</span><span>hoy</span></span>
                    <div class="usage-pill" role="status" aria-live="polite" aria-atomic="true">
                        <span class="usage-label-text">IA y Flashcards</span>
                        <span id="free-usage-count">--/--</span>
                    </div>
                    <a class="upgrade-btn-small" href="/pricing">Ver pases <span aria-hidden="true">↗</span></a>
                </div>
            </div>
        `;

        if (document.body) {
            document.body.insertAdjacentHTML('beforeend', barHTML);
        } else {
            // Fallback si corre en head
            document.addEventListener('DOMContentLoaded', () => {
                document.body.insertAdjacentHTML('beforeend', barHTML);
            });
        }
    }

    /**
     * Actualiza la barra de estado con los datos del usuario.
     */
    updateFreemiumStatus(user) {
        // Excluir de las páginas de Flashcards y Quiz para evitar solapamientos e interrupción de la UI de estudio
        const isExcludedPage = window.location.pathname.includes('/flashcards') || 
                               window.location.pathname.includes('/quiz') || 
                               window.location.pathname.endsWith('flashcards.html') || 
                               window.location.pathname.endsWith('quiz.html');

        this.injectFreemiumStatusBar();
        const bar = document.getElementById('freemium-status-bar');
        const countSpan = document.getElementById('free-usage-count');
        const simCountSpan = document.getElementById('free-sim-usage-count');

        const tier = user ? String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase().trim() : 'free';
        const status = user ? String(user.subscriptionStatus || user.subscription_status || 'pending').toLowerCase().trim() : 'pending';
        const isPaidActive = user && (tier === 'basic' || tier === 'advanced') && status === 'active';
        const isOptimistic = Boolean(user && user._isOptimistic);

        if (isExcludedPage || document.body.classList.contains('auth-page') || !user || isPaidActive || user.role === 'admin' || isOptimistic || tier === 'unknown') {
            if (bar) { bar.hidden = true; bar.classList.remove('visible'); }
            document.body.classList.remove('has-trial-mode');
            return;
        }

        // Es Freemium/Pending
        if (bar) {
            bar.classList.add('visible');
            bar.hidden = false;
            document.body.classList.add('has-trial-mode');
        }

        const isEmailVerified = user.emailVerified !== false;
        const usage = Number(user.usageCount !== undefined ? user.usageCount : (user.usage_count || 0));
        const limit = Number(user.maxFreeLimit !== undefined ? user.maxFreeLimit : (user.max_free_limit || 10));
        const remaining = isEmailVerified ? Math.max(0, limit - usage) : 0;

        const simUsed = Number(user.dailySimulatorUsage !== undefined ? user.dailySimulatorUsage : (user.daily_simulator_usage || 0));
        const simLimit = Number(user.limits?.simulator !== undefined ? user.limits.simulator : 5);

        const upgradeBtn = bar ? bar.querySelector('.upgrade-btn-small') : null;
        const labelSpan = bar ? bar.querySelector('.usage-label-text') : null;

        if (!isEmailVerified) {
            if (labelSpan) labelSpan.textContent = 'sin activar';
            if (simCountSpan) simCountSpan.textContent = `0/${simLimit}`;
            if (upgradeBtn) {
                upgradeBtn.textContent = 'Verificar correo';
                upgradeBtn.href = '/profile';
            }
        } else {
            if (labelSpan) labelSpan.textContent = 'IA y Flashcards';
            if (simCountSpan) simCountSpan.textContent = `${Math.min(simUsed, simLimit)}/${simLimit}`;
            if (upgradeBtn) {
                upgradeBtn.textContent = 'Ver pases ↗';
                upgradeBtn.href = '/pricing';
            }
        }

        if (countSpan) {
            const newText = isEmailVerified ? `${remaining}/${limit}` : `0/${limit}`;
            const pill = countSpan.closest('.usage-pill');

            countSpan.textContent = newText;
            if (pill) {
                if (!isEmailVerified) {
                    pill.classList.add('low-lives');
                    pill.title = 'Confirma tu correo para activar tus 10 créditos mensuales de IA y Flashcards.';
                } else if (remaining <= 2) {
                    pill.classList.add('low-lives');
                    pill.title = 'Créditos de IA y Flashcards (se renuevan cada 30 días). Simulacros rápidos gratis: 5/día.';
                } else {
                    pill.classList.remove('low-lives');
                    pill.title = 'Créditos de IA y Flashcards (se renuevan cada 30 días). Simulacros rápidos gratis: 5/día.';
                }
            }
        }
    }

    /**
     * Muestra un Toast temporal no intrusivo con soporte de tipos e iconos dual-theme.
     * @param {string} message - Texto del mensaje
     * @param {'info'|'success'|'error'|'warning'|'life'} type - Tipo semántico del toast
     * @param {number} duration - Duración en milisegundos (default: 3200)
     */
    showToast(message, type = 'info', duration = 3200) {
        let container = document.getElementById('hub-toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'hub-toast-container';
            container.className = 'hub-toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `hub-toast toast-${type}`;
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
        toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
        
        let iconClass = 'fa-info-circle';
        if (type === 'success') iconClass = 'fa-check-circle';
        else if (type === 'error') iconClass = 'fa-times-circle';
        else if (type === 'warning') iconClass = 'fa-exclamation-triangle';
        else if (type === 'life') iconClass = 'fa-bolt';

        const iconWrapper = document.createElement('span');
        iconWrapper.className = 'hub-toast-icon';
        const icon = document.createElement('i');
        icon.className = `fas ${iconClass}`;
        iconWrapper.appendChild(icon);

        // Sanitizar emojis iniciales redundantes para evitar doble icono visual
        const cleanMsg = String(message || '')
            .replace(/^([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{FE00}-\u{FE0F}\u{200D}]+\s*)+/u, '')
            .trim();

        const messageWrapper = document.createElement('span');
        messageWrapper.className = 'hub-toast-msg';
        messageWrapper.textContent = cleanMsg;

        toast.append(iconWrapper, messageWrapper);

        container.appendChild(toast);

        // Forzar reflow para animación suave
        requestAnimationFrame(() => {
            toast.classList.add('show');
        });

        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => {
                if (toast.parentElement) toast.parentElement.removeChild(toast);
            }, 300);
        }, duration);
    }

    _escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * Muestra una notificación en tiempo real cuando se consume un crédito mensual en cuenta Free.
     * @param {number} remaining - Créditos restantes
     * @param {number} limit - Límite total (10)
     */
    showLifeDecrementToast(remaining, limit = 10) {
        const numRemaining = Number(remaining);
        const numLimit = Number(limit) || 10;

        if (numRemaining <= 0) {
            // Informar que consumió el último crédito sin mostrar modal prematuramente.
            this.showToast(`Usaste tu último crédito mensual de IA y Flashcards (0/${numLimit}).`, 'warning', 4000);
            return;
        }

        if (numRemaining === 1 || numRemaining === 2) {
            this.showToast(`Te quedan ${numRemaining}/${numLimit} créditos mensuales de IA y Flashcards.`, 'warning', 3500);
        } else {
            this.showToast(`1 crédito usado. Te quedan ${numRemaining}/${numLimit} para IA y Flashcards.`, 'life', 2800);
        }
    }

    /**
     * Reemplazo centralizado y seguro de alert()
     */
    showAlert(message, title = 'Aviso', buttonText = 'Aceptar') {
        if (window.confirmationModal && typeof window.confirmationModal.showAlert === 'function') {
            return window.confirmationModal.showAlert(message, title, buttonText);
        }
        this.showToast(message, 'info');
        return Promise.resolve(true);
    }

    /**
     * Reemplazo centralizado y seguro de confirm()
     */
    showConfirm(message, title = 'Confirmación', confirmText = 'Confirmar', cancelText = 'Cancelar') {
        if (window.confirmationModal && typeof window.confirmationModal.show === 'function') {
            return window.confirmationModal.show(message, title, confirmText, cancelText);
        }
        return Promise.resolve(window.confirm(message));
    }
    /**
     * Muestra el modal de bienvenida o renovación de vidas mensual para usuarios free.
     */
    checkAndShowWelcomeModal(user) {
        if (!user || user._isOptimistic) return;

        // 🛡️ REGLA: Si la cuenta no está verificada, no tiene vidas activas; nunca mostrar modal
        if (user.emailVerified === false) return;

        // Excluir de páginas de examen y estudio para no interrumpir simulacros ni flashcards
        const isExcludedPage = window.location.pathname.includes('/flashcards') || 
                               window.location.pathname.includes('/quiz') || 
                               window.location.pathname.includes('/simulator') ||
                               window.location.pathname.endsWith('flashcards.html') || 
                               window.location.pathname.endsWith('quiz.html') ||
                               window.location.pathname.endsWith('simulator-dashboard.html');
        if (isExcludedPage) return;

        // Solo para usuarios estrictamente free (nunca para basic, advanced ni admin)
        if (user.role === 'admin') return;

        const tier = String(user.subscriptionTier || user.subscription_tier || 'free').toLowerCase().trim();
        const status = String(user.subscriptionStatus || user.subscription_status || 'pending').toLowerCase().trim();
        if (tier !== 'free' || status === 'active') return;

        // Solo mostrar si usage_count es 0 (indica vidas completas, es decir, renovación mensual)
        const usage = user.usageCount !== undefined ? user.usageCount : (user.usage_count || 0);
        if (usage > 0) return;

        const lastRenewalStr = user.lastFreeRenewal || user.last_free_renewal;
        if (!lastRenewalStr) return;

        // Estandarizar la fecha a string simple (YYYY-MM-DD)
        const lastRenewalDate = (lastRenewalStr instanceof Date)
            ? lastRenewalStr.toISOString().split('T')[0]
            : String(lastRenewalStr).split('T')[0];

        // Clave aislada por usuario para evitar que cuentas nuevas en la misma máquina hereden marcas antiguas
        const userId = user.id || user.email || 'anonymous';
        const storageKey = `lastSeenFreeRenewal_${userId}`;
        const lastSeen = localStorage.getItem(storageKey);

        // Si es el registro inicial (creación en la misma fecha o primera vez que inicia sesión):
        const createdStr = user.createdAt || user.created_at;
        const createdDate = createdStr 
            ? ((createdStr instanceof Date) ? createdStr.toISOString().split('T')[0] : String(createdStr).split('T')[0])
            : null;

        // 🛡️ NUNCA mostrar modal al registrarse por primera vez:
        if (!lastSeen || (createdDate && createdDate === lastRenewalDate)) {
            // Guardar silenciosamente para este usuario y salir sin mostrar modal intrusivo
            localStorage.setItem(storageKey, lastRenewalDate);
            return;
        }

        // Si ya vio la renovación de esta fecha específica, no hacemos nada
        if (lastSeen === lastRenewalDate) return;

        const modalId = 'welcome-freemium-modal';
        if (document.getElementById(modalId)) return;

        const modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'auth-prompt-modal active';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'renewal-modal-title');
        modal.innerHTML = '<div class="modal-content"><div class="modal-header"><h2 id="renewal-modal-title">Tus créditos están listos</h2><button type="button" class="modal-close-btn" aria-label="Cerrar modal">&times;</button></div><div class="modal-body"><p>Se renovaron tus 10 créditos mensuales para Tutor IA y Flashcards. Además, cuentas con hasta 5 simulacros rápidos gratis al día.</p></div><div class="modal-footer"><button type="button" class="btn-primary">Continuar</button></div></div>';
        document.body.append(modal);

        const handleClose = () => this.closeWelcomeModal(modalId, lastRenewalDate, userId);
        const primaryBtn = modal.querySelector('.btn-primary') || modal.querySelector('button');
        const closeIconBtn = modal.querySelector('.modal-close-btn');
        if (primaryBtn) primaryBtn.addEventListener('click', handleClose);
        if (closeIconBtn && closeIconBtn !== primaryBtn) closeIconBtn.addEventListener('click', handleClose);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) handleClose();
        });
        this._bindModalEscape(modal, handleClose);
        this.pushModalState(modalId);
        if (primaryBtn && typeof primaryBtn.focus === 'function') primaryBtn.focus();
    }

    closeWelcomeModal(id, lastRenewalDate, userId) {
        const modal = document.getElementById(id);
        if (modal) {
            this._unbindModalEscape(modal);
            modal.classList?.remove('active', 'visible', 'open');
            modal.style.display = 'none';
            if (typeof modal.remove === 'function') modal.remove();
            this.popModalState(id);
        }
        if (lastRenewalDate) {
            try {
                if (userId) {
                    localStorage.setItem(`lastSeenFreeRenewal_${userId}`, lastRenewalDate);
                }
                localStorage.setItem('lastSeenFreeRenewal', lastRenewalDate);
                localStorage.setItem('hasSeenFreemiumWelcome_v2', 'true');
            } catch (_) {
                // Ignorar errores de almacenamiento restringido sin bloquear el cierre del modal
            }
        }
    }
}

const _isUIManagerJestEnv = typeof process !== 'undefined' && process.env && Boolean(process.env.JEST_WORKER_ID);

// Inicializar y exponer globalmente solo en navegador real
if (typeof window !== 'undefined' && typeof document !== 'undefined' && !_isUIManagerJestEnv) {
    window.uiManager = new UIManager();

    // Hook automático para la barra al cargar sesión
    // Esperamos a que sessionManager esté listo, o escuchamos directamente aquí si App no lo hace
    if (window.sessionManager) {
        window.sessionManager.onStateChange((user) => {
            window.uiManager.updateFreemiumStatus(user);
            window.uiManager.checkAndShowWelcomeModal(user);
        });
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { UIManager };
}
