/**
 * admin.js
 * Capa de Presentación - Panel de Gestión Minimalista de Hub Academia.
 *
 * Dominios operativos activos:
 *  1. Preguntas y Casuísticas (CRUD, importación JSON/Excel, imágenes TinyMCE)
 *  2. Boletín IA (CRUD exclusivo para 'noticia' y 'paper' con publish_in_bulletin = true)
 *  3. Usuarios y Planes (CRUD de alumnos y administradores, gestión de suscripciones)
 */

const ADMIN_BULLETIN_TYPES = Object.freeze([
    { id: 'noticia', name: 'Noticia' },
    { id: 'paper', name: 'Paper / Investigación' }
]);

/**
 * Escapa texto plano para interpolación segura en plantillas HTML.
 * @param {*} value
 * @returns {string}
 */
function safeAdminHtml(value) {
    if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
        return window.escapeHtml(value ?? '');
    }
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Renderiza una tarjeta administrativa autocontenida para los dominios activos
 * ('question', 'case', 'bulletin', 'student', 'admin').
 * @param {object} item
 * @param {string} type
 * @param {string} [subtitle='']
 * @param {boolean} [showResetPassword=false]
 * @returns {string}
 */
function createAdminItemCardHTML(item, type, subtitle = '', showResetPassword = false) {
    const safeId = safeAdminHtml(item.id);
    let rawDisplayName = item.name || '';

    if (type === 'bulletin') {
        rawDisplayName = item.title || item.name || 'Publicación sin título';
    } else if (type === 'case') {
        const cleanCaseText = item.description_text ? String(item.description_text).replace(/<[^>]*>/g, '').trim() : '';
        rawDisplayName = item.title
            || (item.code ? `Caso: ${item.code}` : '')
            || (cleanCaseText ? (cleanCaseText.length > 80 ? `${cleanCaseText.substring(0, 80)}...` : cleanCaseText) : 'Casuística sin título');
    } else if (type === 'question') {
        const cleanText = item.question_text ? String(item.question_text).replace(/<[^>]*>/g, '') : '';
        rawDisplayName = cleanText
            ? (cleanText.length > 110 ? `${cleanText.substring(0, 107)}...` : cleanText)
            : 'Pregunta sin texto';
    } else if (type === 'student' || type === 'admin') {
        rawDisplayName = item.name || item.email || 'Usuario sin nombre';
    }

    const displayName = safeAdminHtml(rawDisplayName);
    const resetPasswordButton = showResetPassword
        ? `<button type="button" class="reset-pass-btn-small" data-id="${safeId}" title="Restablecer Contraseña"><i class="fas fa-key"></i></button>`
        : '';

    let areaBadge = '';
    let extraSubtitle = subtitle;
    let roleAttr = '';
    let tierAttr = '';
    let statusAttr = '';

    if (type === 'bulletin') {
        const rType = item.resource_type === 'paper' ? 'paper' : 'noticia';
        const typeLabel = rType === 'paper' ? 'Paper' : 'Noticia';
        areaBadge = `
            <div class="admin-card-badges">
                <span class="admin-badge admin-badge-indigo">Boletín IA</span>
                <span class="admin-badge admin-badge-muted">${typeLabel}</span>
            </div>
        `;
    } else if (type === 'question') {
        const isMedicine = item.domain === 'medicine';
        const isEducation = item.domain === 'education';
        const domainClass = isMedicine ? 'admin-badge-green' : 'admin-badge-blue';
        const domainLabel = isMedicine ? 'SALUD' : isEducation ? 'EDUCACIÓN' : safeAdminHtml(item.domain?.toUpperCase() || 'GENERAL');

        const baseBadge = `<span class="admin-badge ${domainClass}">${domainLabel} • ${safeAdminHtml(item.target || 'General')}</span>`;
        const topicBadge = item.topic ? `<span class="admin-badge admin-badge-muted">${safeAdminHtml(item.topic)}</span>` : '';

        let caseBadge = '';
        if (item.case_id) {
            const caseCode = safeAdminHtml(item.case_code || 'CASO');
            const caseOrder = item.case_order ? `Preg. #${safeAdminHtml(item.case_order)}` : '';
            const caseTitle = item.case_title ? ` - ${safeAdminHtml(item.case_title)}` : '';
            caseBadge = `<span class="admin-badge admin-badge-indigo case-linked-badge" title="Vinculada al Caso: ${caseCode}${caseTitle}">${caseCode}${caseOrder ? ` • ${caseOrder}` : ''}</span>`;
        }

        areaBadge = `
            <div class="admin-card-badges">
                ${baseBadge}
                ${topicBadge}
                ${caseBadge}
            </div>
        `;

        if (!extraSubtitle && item.case_title) {
            extraSubtitle = `<span><i class="fas fa-layer-group" aria-hidden="true"></i> Caso: <strong>${safeAdminHtml(item.case_title)}</strong></span>`;
        }
    } else if (type === 'case') {
        const codeBadge = item.code ? `<span class="admin-badge admin-badge-indigo">${safeAdminHtml(item.code)}</span>` : '';
        const domainText = item.domain === 'medicine'
            ? 'Salud Profesional'
            : item.domain === 'education'
                ? 'Educación Docente'
                : safeAdminHtml(item.domain ? item.domain.toUpperCase() : 'General');
        const domainBadge = `<span class="admin-badge admin-badge-blue">${domainText}</span>`;
        const qCount = parseInt(item.questions_count, 10) || 0;
        const questionsBadge = `<span class="admin-badge admin-badge-green">${qCount} ${qCount === 1 ? 'pregunta vinculada' : 'preguntas vinculadas'}</span>`;

        areaBadge = `
            <div class="admin-card-badges">
                ${codeBadge}
                ${domainBadge}
                ${questionsBadge}
            </div>
        `;

        if (!extraSubtitle && item.description_text) {
            const cleanDesc = String(item.description_text).replace(/<[^>]*>/g, '').trim();
            if (cleanDesc && cleanDesc !== rawDisplayName) {
                extraSubtitle = safeAdminHtml(cleanDesc.length > 120 ? `${cleanDesc.substring(0, 120)}...` : cleanDesc);
            }
        }
    } else if (type === 'student') {
        const tier = (item.subscriptionTier || item.subscription_tier || 'free').toUpperCase();
        const status = (item.subscriptionStatus || item.subscription_status || 'pending').toUpperCase();
        const expiresAt = item.subscriptionExpiresAt || item.subscription_expires_at;

        const tierClass = tier === 'BASIC'
            ? 'admin-badge-blue'
            : tier === 'ADVANCED'
                ? 'admin-badge-purple'
                : 'admin-badge-muted';
        const statusClass = status === 'ACTIVE'
            ? 'admin-badge-green'
            : status === 'EXPIRED'
                ? 'admin-badge-danger'
                : 'admin-badge-muted';

        let dateStr = '';
        if (expiresAt) {
            const parsedDate = new Date(expiresAt);
            if (!Number.isNaN(parsedDate.getTime())) {
                const formattedDate = parsedDate.toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric'
                });
                dateStr = `📅 Expira: ${formattedDate}`;
            }
        }

        roleAttr = 'student';
        tierAttr = tier.toLowerCase();
        statusAttr = status.toLowerCase();

        areaBadge = `
            <div class="admin-card-badges">
                <span class="admin-badge ${tierClass}">${safeAdminHtml(tier)}</span>
                <span class="admin-badge ${statusClass}">${safeAdminHtml(status)}</span>
                ${dateStr ? `<span class="admin-badge admin-badge-muted">${safeAdminHtml(dateStr)}</span>` : ''}
            </div>
        `;
    } else if (type === 'admin') {
        roleAttr = 'admin';
        tierAttr = 'admin';
        statusAttr = 'active';
        areaBadge = `
            <div class="admin-card-badges">
                <span class="admin-badge admin-badge-purple">ADMIN</span>
            </div>
        `;
    }

    const subtitleHTML = extraSubtitle ? `<div class="item-subtitle">${extraSubtitle}</div>` : '';

    if (type === 'bulletin') {
        const rType = item.resource_type === 'paper' ? 'paper' : 'noticia';
        const isVisible = item.visible === true || String(item.visible).toLowerCase() === 'true' || item.visible === 1 || item.visible === undefined;

        let thumbnailHTML = '';
        if (item.image_url && String(item.image_url).trim() !== '') {
            const resolvedThumb = (typeof window !== 'undefined' && typeof window.resolveImageUrl === 'function')
                ? window.resolveImageUrl(item.image_url, rType)
                : item.image_url;
            thumbnailHTML = `
                <div class="admin-item-thumbnail" title="Portada asignada">
                    <img src="${safeAdminHtml(resolvedThumb)}" alt="Preview" loading="lazy" decoding="async">
                </div>
            `;
        } else {
            const fallbackIcon = rType === 'paper' ? 'fa-microscope' : 'fa-newspaper';
            thumbnailHTML = `
                <div class="admin-item-thumbnail empty-thumbnail" title="Sin portada personalizada">
                    <i class="fas ${fallbackIcon}" aria-hidden="true"></i>
                </div>
            `;
        }

        return `
            <div class="admin-item-card item-card resource-item-card" data-resource-type="${rType}" data-name="${safeAdminHtml(item.title || item.name || rawDisplayName)}" data-publication="bulletin" data-visible="${isVisible ? 'true' : 'false'}">
                <div class="admin-item-checkbox-wrapper">
                    <input type="checkbox" class="admin-item-checkbox" data-type="bulletin" data-id="${safeId}" title="Seleccionar para acción masiva">
                </div>
                ${thumbnailHTML}
                <div class="item-card-content">
                    <h3>${displayName}</h3>
                    ${areaBadge}
                    ${subtitleHTML}
                </div>
                <div class="admin-item-indicators">
                    <span class="indicator-badge visible-badge ${isVisible ? 'active' : 'inactive'}" title="${isVisible ? 'Visible en Boletín IA' : 'Oculto al Público'}">
                        <i class="fas ${isVisible ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i>
                    </span>
                </div>
                <div class="item-actions">
                    <button type="button" class="edit-btn-small" data-type="bulletin" data-id="${safeId}" title="Editar">
                        <i class="fas fa-edit" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="delete-btn-small" data-type="bulletin" data-id="${safeId}" title="Eliminar">
                        <i class="fas fa-trash-alt" aria-hidden="true"></i>
                    </button>
                </div>
            </div>
        `;
    }

    return `
        <div class="admin-item-card item-card" data-resource-type="${safeAdminHtml(type)}" data-role="${safeAdminHtml(roleAttr)}" data-tier="${safeAdminHtml(tierAttr)}" data-status="${safeAdminHtml(statusAttr)}" data-email="${safeAdminHtml(item.email || '')}" data-name="${safeAdminHtml(item.name || rawDisplayName)}" data-domain="${safeAdminHtml(item.domain || '')}" data-target="${safeAdminHtml(item.target || '')}" data-case-id="${safeAdminHtml(item.case_id || '')}">
            <div class="admin-item-checkbox-wrapper">
                <input type="checkbox" class="admin-item-checkbox" data-type="${safeAdminHtml(type)}" data-id="${safeId}" title="Seleccionar para acción masiva">
            </div>
            <div class="item-card-content">
                <h3>${displayName}</h3>
                ${areaBadge}
                ${subtitleHTML}
            </div>
            <div class="item-actions">
                ${resetPasswordButton}
                <button type="button" class="edit-btn-small" data-type="${safeAdminHtml(type)}" data-id="${safeId}" title="Editar">
                    <i class="fas fa-edit" aria-hidden="true"></i>
                </button>
                <button type="button" class="delete-btn-small" data-type="${safeAdminHtml(type)}" data-id="${safeId}" title="Eliminar">
                    <i class="fas fa-trash-alt" aria-hidden="true"></i>
                </button>
            </div>
        </div>
    `;
}

class AdminManager {
    constructor() {
        // Almacenes de datos de los 3 dominios operativos
        this.allQuestions = [];
        this.allCases = [];
        this.allBulletinItems = [];
        this.allStudents = [];
        this.allAdmins = [];

        // Estado de ordenamiento por pestaña
        this.tabSortState = {
            'tab-questions': 'date-desc',
            'tab-cases': 'date-desc',
            'tab-bulletin': 'date-desc',
            'tab-students': 'date-desc'
        };
        this.previewTimer = null;

        // Estado de búsqueda y filtros persistentes
        this.searchState = {
            'tab-questions': { search: '', filter: 'all' },
            'tab-cases': { search: '', filter: 'all' },
            'tab-bulletin': { search: '', filter: 'all' },
            'tab-students': { search: '', filter: 'all', role: 'all', tier: 'all' }
        };

        // Selección masiva
        this.selectedIds = [];
        this.selectedType = '';
        this.lastCheckedCheckbox = null;

        // Estado de Preguntas y Casuísticas (filtrado en servidor)
        this.currentQuestionDomain = 'all';
        this.currentQuestionCaseFilter = 'all';
        this.currentQuestionSearch = '';
        this.searchTimeout = null;

        this.currentCaseDomain = 'all';
        this.currentCaseSearch = '';
        this.caseSearchTimeout = null;

        // Elementos del DOM
        this.genericModal = document.getElementById('generic-modal');
        this.genericForm = document.getElementById('generic-form');
        this.sectionsContainer = document.getElementById('admin-main-container');

        this.handleResetPassword = this.handleResetPassword.bind(this);

        this.init();
    }

    init() {
        this.setupEventListeners();
        this.loadAllData();
    }

    setupEventListeners() {
        const tabsEl = document.querySelector('.admin-tabs');
        if (tabsEl) {
            tabsEl.addEventListener('click', (e) => {
                const tabBtn = e.target.closest ? e.target.closest('.tab-link') : (e.target.classList?.contains('tab-link') ? e.target : null);
                if (tabBtn && tabBtn.dataset?.tab) {
                    this.switchTab(tabBtn.dataset.tab);
                }
            });
        }

        this.setupMainContainerDelegation();

        if (this.genericForm) {
            this.genericForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.saveGenericForm();
            });
        }

        // Cerrar modal solo si el clic empieza y termina en el backdrop, o en botón cerrar
        let isMouseDownOnBackdrop = false;
        if (this.genericModal) {
            this.genericModal.addEventListener('mousedown', (e) => {
                isMouseDownOnBackdrop = (e.target === this.genericModal);
            });

            this.genericModal.addEventListener('click', (e) => {
                if (e.target.closest && e.target.closest('.modal-close')) {
                    e.stopPropagation();
                    this.closeGenericModal();
                    return;
                }
                if (e.target === this.genericModal && isMouseDownOnBackdrop) {
                    e.stopPropagation();
                    this.closeGenericModal();
                }
                isMouseDownOnBackdrop = false;
            });
        }

        const handleSearchFilter = (e) => {
            const cls = e.target?.classList;
            if (!cls) return;
            if (
                cls.contains('admin-search-input') ||
                cls.contains('admin-type-filter') ||
                cls.contains('admin-role-filter') ||
                cls.contains('admin-tier-filter')
            ) {
                this.clearBulkSelection();

                clearTimeout(this.searchTimeout);
                const input = e.target;

                this.searchTimeout = setTimeout(() => {
                    const tabId = input.dataset.targetTab || input.dataset.tab;
                    if (!tabId) return;

                    const tabContent = document.getElementById(tabId);
                    if (!tabContent) return;

                    const searchInput = tabContent.querySelector('.admin-search-input');
                    const typeSelect = tabContent.querySelector('.admin-type-filter');
                    const roleSelect = tabContent.querySelector('.admin-role-filter');
                    const tierSelect = tabContent.querySelector('.admin-tier-filter');

                    this.searchState[tabId] = {
                        search: searchInput ? searchInput.value.trim() : '',
                        filter: typeSelect ? typeSelect.value : 'all',
                        role: roleSelect ? roleSelect.value : 'all',
                        tier: tierSelect ? tierSelect.value : 'all'
                    };

                    this.applySearchFilterForTab(tabId);
                }, 200);
            }
        };

        const mainContainer = document.getElementById('admin-main-container');
        if (mainContainer) {
            mainContainer.addEventListener('input', handleSearchFilter);
            mainContainer.addEventListener('change', handleSearchFilter);

            mainContainer.addEventListener('change', (e) => {
                if (e.target?.classList?.contains('tab-sort-select')) {
                    this.clearBulkSelection();
                    const tabId = e.target.dataset.tab;
                    this.tabSortState[tabId] = e.target.value;
                    this.renderCurrentTab();
                }
            });

            // Selección masiva blindada (estrictamente elementos visibles + Shift+Clic)
            mainContainer.addEventListener('click', (e) => {
                if (e.target?.classList?.contains('admin-item-checkbox')) {
                    const currentCheckbox = e.target;
                    const id = currentCheckbox.dataset.id;
                    const type = currentCheckbox.dataset.type;

                    const activeTab = document.querySelector('.tab-content.active');
                    if (!activeTab) return;

                    const isCardVisible = (cb) => {
                        const card = cb.closest('.admin-item-card, .item-card');
                        return Boolean(card && card.style.display !== 'none');
                    };

                    if (!isCardVisible(currentCheckbox)) return;

                    // Evitar mezcla de tipos distintos en la misma selección (ej. alumnos + admins)
                    if (this.selectedType && type && this.selectedType !== type && this.selectedIds.length > 0) {
                        const wasChecked = currentCheckbox.checked;
                        this.clearBulkSelection();
                        currentCheckbox.checked = wasChecked;
                    }
                    this.selectedType = type;

                    const visibleCheckboxes = Array.from(activeTab.querySelectorAll('.admin-item-checkbox'))
                        .filter(cb => isCardVisible(cb) && (!type || cb.dataset.type === type));

                    if (
                        e.shiftKey &&
                        this.lastCheckedCheckbox &&
                        activeTab.contains(this.lastCheckedCheckbox) &&
                        isCardVisible(this.lastCheckedCheckbox) &&
                        this.lastCheckedCheckbox.dataset.type === type
                    ) {
                        const start = visibleCheckboxes.indexOf(currentCheckbox);
                        const end = visibleCheckboxes.indexOf(this.lastCheckedCheckbox);

                        if (start !== -1 && end !== -1) {
                            const rangeStart = Math.min(start, end);
                            const rangeEnd = Math.max(start, end);
                            const isChecked = currentCheckbox.checked;

                            for (let i = rangeStart; i <= rangeEnd; i++) {
                                const cb = visibleCheckboxes[i];
                                cb.checked = isChecked;
                                const itemVal = cb.dataset.id;
                                if (isChecked) {
                                    if (!this.selectedIds.includes(itemVal)) {
                                        this.selectedIds.push(itemVal);
                                    }
                                } else {
                                    this.selectedIds = this.selectedIds.filter(itemId => itemId !== itemVal);
                                }
                            }
                        }
                    } else if (currentCheckbox.checked) {
                        if (!this.selectedIds.includes(id)) {
                            this.selectedIds.push(id);
                        }
                    } else {
                        this.selectedIds = this.selectedIds.filter(itemId => itemId !== id);
                    }

                    this.lastCheckedCheckbox = currentCheckbox;
                    this.updateBulkActionsBar();
                }
            });
        }

        const selectVisibleBtn = document.getElementById('bulk-select-visible-btn');
        if (selectVisibleBtn) {
            selectVisibleBtn.addEventListener('click', () => this.selectVisibleItems());
        }

        const cancelBtn = document.getElementById('bulk-cancel-selection-btn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => this.clearBulkSelection());
        }

        const bulkDeleteBtn = document.getElementById('bulk-delete-btn');
        if (bulkDeleteBtn) {
            bulkDeleteBtn.addEventListener('click', () => this.handleBulkDelete());
        }
    }

    setupMainContainerDelegation() {
        const mainContainer = document.getElementById('admin-main-container');
        if (!mainContainer) return;

        mainContainer.addEventListener('click', (e) => {
            const editBtn = e.target.closest?.('.edit-btn-small');
            const deleteBtn = e.target.closest?.('.delete-btn-small');
            const resetPassBtn = e.target.closest?.('.reset-pass-btn-small');

            if (editBtn) {
                e.preventDefault();
                this.openGenericModal(editBtn.dataset.type, editBtn.dataset.id);
            }

            if (deleteBtn) {
                e.preventDefault();
                this.handleDelete(deleteBtn.dataset.type, deleteBtn.dataset.id);
            }

            if (resetPassBtn) {
                e.preventDefault();
                this.handleResetPassword(resetPassBtn.dataset.id);
            }
        });
    }

    switchTab(tabId) {
        this.clearBulkSelection();
        this.currentTab = tabId;

        document.querySelectorAll('.tab-link').forEach((btn) => {
            btn.classList.remove('active');
            btn.setAttribute('aria-selected', 'false');
        });
        const activeBtn = document.querySelector(`[data-tab="${tabId}"]`);
        if (activeBtn) {
            activeBtn.classList.add('active');
            activeBtn.setAttribute('aria-selected', 'true');
        }

        document.querySelectorAll('.tab-content').forEach((c) => {
            c.classList.remove('active');
            c.style.display = '';
        });

        const activeContainer = document.getElementById(tabId);
        if (activeContainer) {
            activeContainer.classList.add('active');
            activeContainer.style.display = '';
        }

        this.renderCurrentTab();
    }

    renderCurrentTab() {
        const activeTab = this.currentTab || document.querySelector('.admin-tabs .tab-link.active')?.dataset.tab || 'tab-questions';
        this.currentTab = activeTab;

        if (activeTab === 'tab-questions') this.displayQuestions();
        else if (activeTab === 'tab-cases') this.displayCases();
        else if (activeTab === 'tab-bulletin') this.displayBulletin();
        else if (activeTab === 'tab-students') this.displayStudents();
    }

    sortData(data, type = 'default', tabId) {
        if (!data || !Array.isArray(data)) return [];
        const sortOrder = (this.tabSortState && this.tabSortState[tabId]) || 'date-desc';

        const getLabel = (item) => {
            if (type === 'bulletin' || type === 'case') return item.title || item.name || item.code || '';
            if (type === 'question') return item.question_text || '';
            return item.name || item.email || '';
        };

        const getTimestamp = (item) => (
            item.created_at ? new Date(item.created_at).getTime() : (parseInt(item.id, 10) || 0)
        );

        return [...data].sort((a, b) => {
            switch (sortOrder) {
                case 'alpha-asc':
                    return getLabel(a).localeCompare(getLabel(b));
                case 'alpha-desc':
                    return getLabel(b).localeCompare(getLabel(a));
                case 'date-asc':
                    return getTimestamp(a) - getTimestamp(b);
                case 'date-desc':
                default:
                    return getTimestamp(b) - getTimestamp(a);
            }
        });
    }

    async loadAllData() {
        try {
            const questionsUrl = new URL(`${window.AppConfig.API_URL}/api/admin/questions`);
            questionsUrl.searchParams.append('domain', this.currentQuestionDomain || 'all');
            if (this.currentQuestionSearch) {
                questionsUrl.searchParams.append('search', this.currentQuestionSearch);
            }

            const casesUrl = new URL(`${window.AppConfig.API_URL}/api/admin/cases`);
            casesUrl.searchParams.append('domain', this.currentCaseDomain || 'all');
            if (this.currentCaseSearch) {
                casesUrl.searchParams.append('search', this.currentCaseSearch);
            }

            const [questionsRes, casesRes, bulletinRes, studentsRes, adminsRes] = await Promise.all([
                window.NetworkService.fetch(questionsUrl.toString()),
                window.NetworkService.fetch(casesUrl.toString()),
                window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/bulletin`),
                window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/students`),
                window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admins`)
            ]);

            for (const res of [questionsRes, casesRes, bulletinRes, studentsRes, adminsRes]) {
                if (!res.ok) throw new Error(`Failed to fetch ${res.url}: ${res.status} ${res.statusText}`);
            }

            this.allQuestions = await questionsRes.json();
            this.allCases = await casesRes.json();
            this.allBulletinItems = await bulletinRes.json();
            this.allStudents = await studentsRes.json();
            this.allAdmins = await adminsRes.json();

            this.renderCurrentTab();
        } catch (error) {
            console.error('❌ Error cargando datos iniciales:', error);
            if (error.message && (error.message.includes('401') || error.message.includes('403') || error.message === 'Unauthorized')) {
                document.body.innerHTML = '';
                window.location.replace('/');
                return;
            }
            if (this.sectionsContainer) {
                this.sectionsContainer.innerHTML = '<p class="error-state">Error al cargar los datos del panel. Asegúrate de que el servidor esté funcionando y las rutas API estén correctas.</p>';
            }
        }
    }

    async refreshEntityByType(type) {
        try {
            if (type === 'question' || type === 'bulk-question') {
                await this.refreshQuestions();
                return;
            }
            if (type === 'case' || type === 'bulk-case') {
                await this.refreshCases();
                return;
            }
            if (type === 'bulletin') {
                const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/bulletin`);
                if (res.ok) this.allBulletinItems = await res.json();
                this.renderCurrentTab();
                return;
            }
            if (type === 'student') {
                const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/students`);
                if (res.ok) this.allStudents = await res.json();
                this.renderCurrentTab();
                return;
            }
            if (type === 'admin') {
                const res = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admins`);
                if (res.ok) this.allAdmins = await res.json();
                this.renderCurrentTab();
                return;
            }
            await this.loadAllData();
        } catch (error) {
            console.error(`❌ Error refrescando entidad (${type}):`, error);
            await this.loadAllData();
        }
    }

    // =========================================================================
    // 1. PREGUNTAS (TAB-QUESTIONS)
    // =========================================================================

    displayQuestions() {
        const container = document.getElementById('tab-questions');
        if (!container) return;

        const sortedQuestions = this.sortData(this.allQuestions, 'question', 'tab-questions');
        const itemsHTML = sortedQuestions.map(q => createAdminItemCardHTML(q, 'question')).join('');

        const domains = [
            { id: 'all', name: 'Todos los Dominios' },
            { id: 'medicine', name: 'Medicina / Salud' },
            { id: 'education', name: 'Educación Docente' }
        ];

        container.innerHTML = `
            <div class="tab-header-controls">
                <div class="tab-top-row">
                    <div class="admin-filters-group">
                        <select class="admin-type-filter admin-domain-filter"
                            title="Filtrar por dominio de preguntas"
                            onchange="window.adminManager.handleDomainChange(this.value)">
                            ${domains.map(d => `<option value="${d.id}" ${this.currentQuestionDomain === d.id ? 'selected' : ''}>${d.name}</option>`).join('')}
                        </select>

                        <select class="admin-type-filter"
                            title="Filtrar por asociación a casos"
                            onchange="window.adminManager.handleQuestionCaseFilterChange(this.value)">
                            <option value="all" ${(!this.currentQuestionCaseFilter || this.currentQuestionCaseFilter === 'all') ? 'selected' : ''}>Todos los Casos / Indep.</option>
                            <option value="linked" ${this.currentQuestionCaseFilter === 'linked' ? 'selected' : ''}>Vinculadas a Caso</option>
                            <option value="unlinked" ${this.currentQuestionCaseFilter === 'unlinked' ? 'selected' : ''}>Independientes (Sin Caso)</option>
                        </select>
                    </div>

                    <div class="action-buttons">
                        <button type="button" class="btn-secondary" onclick="window.adminManager.openGenericModal('bulk-question')">
                            <i class="fas fa-file-import" aria-hidden="true"></i> <span class="hide-mobile">Importar</span>
                        </button>
                        <button type="button" class="btn-primary" onclick="window.adminManager.openGenericModal('question')">
                            <i class="fas fa-plus" aria-hidden="true"></i> <span class="hide-mobile">Nueva Pregunta</span>
                        </button>
                    </div>
                </div>

                <div class="tab-search-row">
                    <div class="search-bar-container">
                        <i class="fas fa-search" aria-hidden="true"></i>
                        <input type="text" class="admin-search-input-dynamic"
                            placeholder="Buscar preguntas (Servidor)..."
                            value="${this.escapeHtml(this.currentQuestionSearch)}"
                            oninput="window.adminManager.handleDynamicSearch(this.value)">
                    </div>
                    <div id="questions-counter" class="results-counter">
                        Mostrando ${this.allQuestions.length} resultados
                    </div>
                </div>
            </div>
            <div id="questions-list-container" class="items-list-container">
                ${itemsHTML || '<p class="empty-state">No hay preguntas que coincidan con los filtros.</p>'}
            </div>
        `;
    }

    handleDomainChange(domain) {
        this.clearBulkSelection();
        this.currentQuestionDomain = domain;
        this.refreshQuestions();
    }

    handleQuestionCaseFilterChange(filter) {
        this.clearBulkSelection();
        this.currentQuestionCaseFilter = filter;
        this.refreshQuestions();
    }

    handleDynamicSearch(val) {
        this.clearBulkSelection();
        this.currentQuestionSearch = val;
        clearTimeout(this.searchTimeout);
        this.searchTimeout = setTimeout(() => {
            this.refreshQuestions();
        }, 400);
    }

    async refreshQuestions() {
        this.clearBulkSelection();
        const listContainer = document.getElementById('questions-list-container');
        const counter = document.getElementById('questions-counter');
        if (listContainer) listContainer.style.opacity = '0.5';

        try {
            const url = new URL(`${window.AppConfig.API_URL}/api/admin/questions`);
            url.searchParams.append('domain', this.currentQuestionDomain || 'all');
            if (this.currentQuestionCaseFilter && this.currentQuestionCaseFilter !== 'all') {
                url.searchParams.append('caseFilter', this.currentQuestionCaseFilter);
            }
            if (this.currentQuestionSearch) {
                url.searchParams.append('search', this.currentQuestionSearch);
            }

            const res = await window.NetworkService.fetch(url.toString());
            if (!res.ok) throw new Error('Failed to fetch questions');

            this.allQuestions = await res.json();
            const sortedQuestions = this.sortData(this.allQuestions, 'question', 'tab-questions');
            const itemsHTML = sortedQuestions.map(q => createAdminItemCardHTML(q, 'question')).join('');

            if (listContainer) {
                listContainer.innerHTML = itemsHTML || '<p class="empty-state">No hay preguntas que coincidan con los filtros.</p>';
                listContainer.style.opacity = '1';
            }
            if (counter) {
                counter.innerText = `Mostrando ${this.allQuestions.length} resultados`;
            }
        } catch (error) {
            console.error('❌ Error refrescando preguntas:', error);
            if (listContainer) listContainer.style.opacity = '1';
        }
    }

    // =========================================================================
    // 2. CASUÍSTICAS / CASOS CLÍNICOS (TAB-CASES)
    // =========================================================================

    displayCases() {
        const container = document.getElementById('tab-cases');
        if (!container) return;

        const sortedCases = this.sortData(this.allCases, 'case', 'tab-cases');
        const itemsHTML = sortedCases.map(c => createAdminItemCardHTML(c, 'case')).join('');

        const domains = [
            { id: 'all', name: 'Todos los Dominios' },
            { id: 'medicine', name: 'Salud Profesional' },
            { id: 'education', name: 'Educación Docente' }
        ];

        container.innerHTML = `
            <div class="tab-header-controls">
                <div class="tab-top-row">
                    <div class="admin-filters-group">
                        <select class="admin-type-filter admin-domain-filter"
                            onchange="window.adminManager.handleCaseDomainChange(this.value)">
                            ${domains.map(d => `<option value="${d.id}" ${this.currentCaseDomain === d.id ? 'selected' : ''}>${d.name}</option>`).join('')}
                        </select>
                    </div>

                    <div class="action-buttons">
                        <button type="button" class="btn-secondary" onclick="window.adminManager.openGenericModal('bulk-case')">
                            <i class="fas fa-file-excel" aria-hidden="true"></i> <span class="hide-mobile">Subida Masiva</span>
                        </button>
                        <button type="button" class="btn-primary" onclick="window.adminManager.openGenericModal('case')">
                            <i class="fas fa-plus" aria-hidden="true"></i> <span class="hide-mobile">Nueva Casuística</span>
                        </button>
                    </div>
                </div>

                <div class="tab-search-row">
                    <div class="search-bar-container">
                        <i class="fas fa-search" aria-hidden="true"></i>
                        <input type="text" class="admin-search-input-dynamic"
                            placeholder="Buscar casuísticas por código, título o texto..."
                            value="${this.escapeHtml(this.currentCaseSearch)}"
                            oninput="window.adminManager.handleDynamicCaseSearch(this.value)">
                    </div>
                    <div id="cases-counter" class="results-counter">
                        Mostrando ${this.allCases.length} casuísticas
                    </div>
                </div>
            </div>

            <div id="cases-list-container" class="items-list-container">
                ${itemsHTML || '<p class="empty-state">No hay casuísticas registradas que coincidan con los filtros.</p>'}
            </div>
        `;
    }

    handleCaseDomainChange(domain) {
        this.clearBulkSelection();
        this.currentCaseDomain = domain;
        this.refreshCases();
    }

    handleDynamicCaseSearch(val) {
        this.clearBulkSelection();
        this.currentCaseSearch = val;
        clearTimeout(this.caseSearchTimeout);
        this.caseSearchTimeout = setTimeout(() => {
            this.refreshCases();
        }, 400);
    }

    async refreshCases() {
        this.clearBulkSelection();
        const listContainer = document.getElementById('cases-list-container');
        const counter = document.getElementById('cases-counter');
        if (listContainer) listContainer.style.opacity = '0.5';

        try {
            const url = new URL(`${window.AppConfig.API_URL}/api/admin/cases`);
            url.searchParams.append('domain', this.currentCaseDomain || 'all');
            if (this.currentCaseSearch) {
                url.searchParams.append('search', this.currentCaseSearch);
            }

            const res = await window.NetworkService.fetch(url.toString());
            if (!res.ok) throw new Error('Failed to fetch cases');

            this.allCases = await res.json();
            const sortedCases = this.sortData(this.allCases, 'case', 'tab-cases');
            const itemsHTML = sortedCases.map(c => createAdminItemCardHTML(c, 'case')).join('');

            if (listContainer) {
                listContainer.innerHTML = itemsHTML || '<p class="empty-state">No hay casuísticas registradas que coincidan con los filtros.</p>';
                listContainer.style.opacity = '1';
            }
            if (counter) {
                counter.innerText = `Mostrando ${this.allCases.length} casuísticas`;
            }
        } catch (error) {
            console.error('❌ Error refrescando casuísticas:', error);
            if (listContainer) listContainer.style.opacity = '1';
        }
    }

    // =========================================================================
    // 3. BOLETÍN IA (TAB-BULLETIN) — SOLO NOTICIA Y PAPER
    // =========================================================================

    displayBulletin() {
        const container = document.getElementById('tab-bulletin');
        if (!container) return;

        const sortedItems = this.sortData(this.allBulletinItems || [], 'bulletin', 'tab-bulletin');
        const itemsHTML = sortedItems
            .map(item => createAdminItemCardHTML(item, 'bulletin', item.author ? `por ${this.escapeHtml(item.author)}` : ''))
            .join('');

        const currentSort = (this.tabSortState && this.tabSortState['tab-bulletin']) || 'date-desc';

        const headerHTML = `
            <div class="tab-header-controls">
                <div class="tab-top-row">
                    <div class="admin-filters-group">
                        <select class="admin-type-filter" data-target-tab="tab-bulletin" aria-label="Filtrar por tipo de publicación">
                            <option value="all">Todos los tipos</option>
                            ${ADMIN_BULLETIN_TYPES.map(t => `<option value="${t.id}">${this.escapeHtml(t.name)}</option>`).join('')}
                        </select>
                        <select class="tab-sort-select" data-tab="tab-bulletin" aria-label="Ordenar publicaciones">
                            <option value="date-desc" ${currentSort === 'date-desc' ? 'selected' : ''}>📅 Más Recientes</option>
                            <option value="date-asc" ${currentSort === 'date-asc' ? 'selected' : ''}>📅 Más Antiguos</option>
                            <option value="alpha-asc" ${currentSort === 'alpha-asc' ? 'selected' : ''}>🔤 A-Z</option>
                            <option value="alpha-desc" ${currentSort === 'alpha-desc' ? 'selected' : ''}>🔤 Z-A</option>
                        </select>
                    </div>
                    <div class="action-buttons">
                        <button type="button" class="btn-primary" onclick="window.adminManager.openGenericModal('bulletin')">
                            <i class="fas fa-plus" aria-hidden="true"></i> <span class="hide-mobile">Nueva Publicación</span>
                        </button>
                    </div>
                </div>
                <div class="tab-search-row">
                    <div class="search-bar-container">
                        <i class="fas fa-search" aria-hidden="true"></i>
                        <input type="text" class="admin-search-input" data-target-tab="tab-bulletin" placeholder="Buscar en Boletín IA por título o fuente...">
                    </div>
                </div>
            </div>
        `;

        container.innerHTML = headerHTML + `<div class="items-list-container">${itemsHTML || '<p class="empty-state">No hay publicaciones en el Boletín IA.</p>'}</div>`;
        this.applySearchFilterForTab('tab-bulletin');
    }

    // =========================================================================
    // 4. USUARIOS Y PLANES (TAB-STUDENTS) — ALUMNOS + ADMINISTRADORES
    // =========================================================================

    displayStudents() {
        const container = document.getElementById('tab-students');
        if (!container) return;

        const sortedStudents = this.sortData(this.allStudents || [], 'student', 'tab-students');
        const sortedAdmins = this.sortData(this.allAdmins || [], 'admin', 'tab-students');

        const studentsHTML = sortedStudents
            .map(student => createAdminItemCardHTML(student, 'student', `(${this.escapeHtml(student.email)})`))
            .join('');
        const adminsHTML = sortedAdmins
            .map(admin => createAdminItemCardHTML(admin, 'admin', `(${this.escapeHtml(admin.email)})`))
            .join('');

        const itemsHTML = studentsHTML + adminsHTML;
        container.innerHTML = this._createTabHeaderHTML('student', 'Añadir Alumno', 'tab-students')
            + `<div class="items-list-container">${itemsHTML || '<p class="empty-state">No hay usuarios registrados.</p>'}</div>`;
        this.applySearchFilterForTab('tab-students');
    }

    _createTabHeaderHTML(type, buttonLabel, tabId) {
        const currentSort = (this.tabSortState && this.tabSortState[tabId]) || 'date-desc';
        const isUsersTab = tabId === 'tab-students';
        const searchPlaceholder = isUsersTab ? 'Buscar por nombre o correo...' : 'Buscar...';

        const extraFiltersHTML = isUsersTab ? `
            <select class="admin-role-filter" data-target-tab="tab-students" aria-label="Filtrar por rol">
                <option value="all">Todos los roles</option>
                <option value="student">Alumnos</option>
                <option value="admin">Administradores</option>
            </select>
            <select class="admin-tier-filter" data-target-tab="tab-students" aria-label="Filtrar por plan">
                <option value="all">Todos los planes</option>
                <option value="free">Gratuito (Free)</option>
                <option value="basic">Plan Básico</option>
                <option value="advanced">Plan Avanzado</option>
            </select>
        ` : '';

        const extraActionHTML = isUsersTab ? `
            <button type="button" class="btn-secondary" onclick="window.adminManager.openGenericModal('admin')">
                <i class="fas fa-user-shield" aria-hidden="true"></i> <span class="hide-mobile">Añadir Admin</span>
            </button>
        ` : '';

        return `
            <div class="tab-header-controls">
                <div class="tab-top-row">
                    <div class="admin-filters-group">
                        ${extraFiltersHTML}
                        <select class="tab-sort-select" data-tab="${tabId}" aria-label="Ordenar elementos">
                            <option value="date-desc" ${currentSort === 'date-desc' ? 'selected' : ''}>📅 Más Recientes</option>
                            <option value="date-asc" ${currentSort === 'date-asc' ? 'selected' : ''}>📅 Más Antiguos</option>
                            <option value="alpha-asc" ${currentSort === 'alpha-asc' ? 'selected' : ''}>🔤 A-Z</option>
                            <option value="alpha-desc" ${currentSort === 'alpha-desc' ? 'selected' : ''}>🔤 Z-A</option>
                        </select>
                    </div>
                    <div class="action-buttons">
                        ${extraActionHTML}
                        <button type="button" class="btn-primary" onclick="window.adminManager.openGenericModal('${type}')">
                            <i class="fas fa-plus" aria-hidden="true"></i> <span>${buttonLabel}</span>
                        </button>
                    </div>
                </div>
                <div class="tab-search-row">
                    <div class="search-bar-container">
                        <i class="fas fa-search" aria-hidden="true"></i>
                        <input type="text"
                            class="admin-search-input"
                            placeholder="${searchPlaceholder}"
                            data-target-tab="${tabId}">
                    </div>
                </div>
            </div>
        `;
    }

    // =========================================================================
    // MODALES CRUD (QUESTION, CASE, BULK-QUESTION, BULK-CASE, BULLETIN, STUDENT, ADMIN)
    // =========================================================================

    async openGenericModal(type, id = null) {
        this.genericForm.reset();
        this.genericForm.dataset.type = type;
        this.genericForm.dataset.id = id || '';

        const modal = document.getElementById('generic-modal');
        const title = modal.querySelector('.modal-header h2');
        const fieldsContainer = document.getElementById('generic-form-fields');
        fieldsContainer.innerHTML = '';

        let fieldsHTML = '';
        this.currentItem = null;

        const saveBtn = document.getElementById('generic-save-btn');
        if (saveBtn) {
            saveBtn.innerHTML = 'Guardar';
            saveBtn.style.background = '';
            saveBtn.style.borderColor = '';
            saveBtn.style.boxShadow = '';
        }

        switch (type) {
            case 'question': {
                title.textContent = id ? 'Editar Pregunta' : 'Añadir Pregunta';
                if (id) {
                    this.currentItem = (this.allQuestions || []).find(q => String(q.id) === String(id));
                    if (!this.currentItem) {
                        try {
                            const qRes = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/questions/${id}`);
                            if (qRes.ok) this.currentItem = await qRes.json();
                        } catch (err) {
                            console.warn('⚠️ No se pudo cargar pregunta individual:', err);
                        }
                    }
                }

                const optA = this.currentItem?.options?.[0] || '';
                const optB = this.currentItem?.options?.[1] || '';
                const optC = this.currentItem?.options?.[2] || '';
                const optD = this.currentItem?.options?.[3] || '';
                const optE = this.currentItem?.options?.[4] || '';
                const correctAns = this.currentItem?.correct_answer ?? 0;

                const domains = [
                    { id: 'medicine', name: 'Medicina' },
                    { id: 'education', name: 'Educación' }
                ];

                const initialDomain = this.currentItem?.domain || 'medicine';
                const initialFilteredCases = (this.allCases || []).filter(c => c.domain === initialDomain);

                fieldsHTML = `
                    <fieldset>
                        <legend>Casuística Agrupada / Caso Clínico (Opcional)</legend>
                        <div class="admin-form-grid admin-form-grid-wide">
                            <div>
                                <label class="form-label" for="generic-case-id">Vincular a Casuística Padre</label>
                                <select id="generic-case-id" class="form-input">
                                    <option value="">-- Pregunta Independiente (Sin caso) --</option>
                                    ${initialFilteredCases.map(c => `
                                        <option value="${this.escapeHtml(c.id)}" ${String(this.currentItem?.case_id) === String(c.id) ? 'selected' : ''}>
                                            [${this.escapeHtml(c.code)}] ${this.escapeHtml(c.title || (c.description_text ? c.description_text.replace(/<[^>]*>/g, '').substring(0, 45) + '...' : c.code))}
                                        </option>
                                    `).join('')}
                                </select>
                            </div>
                            <div>
                                <label class="form-label" for="generic-case-order">Orden en el Caso</label>
                                <input type="number" id="generic-case-order" class="form-input" min="1" max="50" value="${this.escapeHtml(this.currentItem?.case_order || 1)}">
                            </div>
                        </div>
                    </fieldset>

                    ${this.createFormGroup('textarea', 'generic-question-text', 'Pregunta (*)', this.formatPlainTextToHtml(this.currentItem?.question_text || ''), true)}
                    <div class="admin-form-grid">
                        ${this.createSelect('generic-domain', 'Dominio (*)', domains, initialDomain, false)}
                        <div id="generic-target-container" style="display: block;">
                            <label class="form-label" for="generic-target">Examen Objetivo (*)</label>
                            <select id="generic-target" class="form-input" onchange="
                                window.adminManager.handleQuestionTargetChange(this.value);
                                const isResidentado = this.value === 'RESIDENTADO';
                                const optEWrap = document.getElementById('generic-opt4-wrapper');
                                if(optEWrap) optEWrap.style.display = isResidentado ? 'block' : 'none';
                                const selectCorrect = document.getElementById('generic-correct-ans');
                                if(selectCorrect) {
                                    const optEOption = selectCorrect.querySelector('option[value=\\'4\\']');
                                    if(isResidentado && !optEOption) {
                                        const newOpt = document.createElement('option');
                                        newOpt.value = '4'; newOpt.textContent = 'Opción E';
                                        selectCorrect.appendChild(newOpt);
                                    } else if (!isResidentado && optEOption) {
                                        optEOption.remove();
                                        if (selectCorrect.value === '4') selectCorrect.value = '0';
                                    }
                                }
                            ">
                                ${initialDomain === 'education' ? `
                                <option value="NOMBRAMIENTO" ${this.currentItem?.target === 'NOMBRAMIENTO' ? 'selected' : ''}>NOMBRAMIENTO</option>
                                <option value="ASCENSO" ${this.currentItem?.target === 'ASCENSO' ? 'selected' : ''}>ASCENSO</option>
                                <option value="ACCESO_CARGOS" ${this.currentItem?.target === 'ACCESO_CARGOS' ? 'selected' : ''}>ACCESO A CARGOS</option>
                                ` : `
                                <option value="ENAM" ${this.currentItem?.target === 'ENAM' ? 'selected' : ''}>ENAM</option>
                                <option value="SERUMS" ${this.currentItem?.target === 'SERUMS' ? 'selected' : ''}>SERUMS</option>
                                <option value="RESIDENTADO" ${this.currentItem?.target === 'RESIDENTADO' ? 'selected' : ''}>RESIDENTADO</option>
                                `}
                            </select>
                        </div>
                    </div>

                    <div id="generic-career-wrapper" style="display: block; margin-top: 15px;">
                        <label class="form-label" for="generic-career">Carrera / Modalidad (*)</label>
                        <select id="generic-career" class="form-input">
                            ${initialDomain === 'education' ? `
                            <option value="EBR - Inicial" ${this.currentItem?.career === 'EBR - Inicial' ? 'selected' : ''}>EBR - Nivel Inicial</option>
                            <optgroup label="EBR - Nivel Primaria">
                                <option value="EBR - Primaria" ${this.currentItem?.career === 'EBR - Primaria' ? 'selected' : ''}>EBR - Primaria (Regular)</option>
                                <option value="EBR Primaria Profesor de Innovación Pedagógica" ${this.currentItem?.career === 'EBR Primaria Profesor de Innovación Pedagógica' ? 'selected' : ''}>EBR Primaria Profesor de Innovación Pedagógica</option>
                                <option value="EBR Primaria Educación Física" ${this.currentItem?.career === 'EBR Primaria Educación Física' ? 'selected' : ''}>EBR Primaria Educación Física</option>
                            </optgroup>
                            <optgroup label="EBR - Nivel Secundaria">
                                <option value="EBR - Secundaria - Arte y Cultura" ${this.currentItem?.career === 'EBR - Secundaria - Arte y Cultura' ? 'selected' : ''}>EBR - Secundaria - Arte y Cultura</option>
                                <option value="EBR - Secundaria - Ciencias Sociales" ${this.currentItem?.career === 'EBR - Secundaria - Ciencias Sociales' ? 'selected' : ''}>EBR - Secundaria - Ciencias Sociales</option>
                                <option value="EBR - Secundaria - Ciencia y Tecnología" ${this.currentItem?.career === 'EBR - Secundaria - Ciencia y Tecnología' ? 'selected' : ''}>EBR - Secundaria - Ciencia y Tecnología</option>
                                <option value="EBR - Secundaria - Comunicación" ${this.currentItem?.career === 'EBR - Secundaria - Comunicación' ? 'selected' : ''}>EBR - Secundaria - Comunicación</option>
                                <option value="EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica" ${this.currentItem?.career === 'EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica' ? 'selected' : ''}>EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica</option>
                                <option value="EBR - Secundaria - Educación Física" ${this.currentItem?.career === 'EBR - Secundaria - Educación Física' ? 'selected' : ''}>EBR - Secundaria - Educación Física</option>
                                <option value="EBR - Secundaria - Educación Religiosa" ${this.currentItem?.career === 'EBR - Secundaria - Educación Religiosa' ? 'selected' : ''}>EBR - Secundaria - Educación Religiosa</option>
                                <option value="EBR - Secundaria - Educación para el Trabajo" ${this.currentItem?.career === 'EBR - Secundaria - Educación para el Trabajo' ? 'selected' : ''}>EBR - Secundaria - Educación para el Trabajo</option>
                                <option value="EBR - Secundaria - Inglés como Lengua Extranjera" ${this.currentItem?.career === 'EBR - Secundaria - Inglés como Lengua Extranjera' ? 'selected' : ''}>EBR - Secundaria - Inglés como Lengua Extranjera</option>
                                <option value="EBR - Secundaria - Matemática" ${this.currentItem?.career === 'EBR - Secundaria - Matemática' ? 'selected' : ''}>EBR - Secundaria - Matemática</option>
                                <option value="EBR - Secundaria - Profesor de Innovación Pedagógica" ${this.currentItem?.career === 'EBR - Secundaria - Profesor de Innovación Pedagógica' ? 'selected' : ''}>EBR - Secundaria - Profesor de Innovación Pedagógica</option>
                            </optgroup>
                            ` : `
                            <option value="Medicina Humana" ${this.currentItem?.career === 'Medicina Humana' ? 'selected' : ''}>Medicina Humana</option>
                            <option value="Enfermería" ${this.currentItem?.career === 'Enfermería' ? 'selected' : ''}>Enfermería</option>
                            `}
                        </select>
                    </div>
                    <div class="admin-form-grid admin-form-section">
                        ${this.createFormGroup('text', 'generic-topic', 'Área de Estudio / Eje temático (opcional)', this.currentItem?.topic || '', false)}
                        ${this.createFormGroup('text', 'generic-subtopic', 'Subtema (Opcional)', this.currentItem?.subtopic || '', false)}
                    </div>
                    <fieldset>
                        <legend>Opciones y Respuesta</legend>
                        <div class="admin-form-grid">
                            ${this.createFormGroup('text', 'generic-opt0', 'Opción A (*)', optA, true)}
                            ${this.createFormGroup('text', 'generic-opt1', 'Opción B (*)', optB, true)}
                            ${this.createFormGroup('text', 'generic-opt2', 'Opción C (*)', optC, true)}
                            <div id="opt3-container" style="display: ${(['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(this.currentItem?.target)) ? 'none' : 'block'};">
                                ${this.createFormGroup('text', 'generic-opt3', 'Opción D (*)', optD, true)}
                            </div>
                            <div id="generic-opt4-wrapper" style="display: ${this.currentItem?.target?.toUpperCase() === 'RESIDENTADO' ? 'block' : 'none'};">
                                ${this.createFormGroup('text', 'generic-opt4', 'Opción E (* Solo Residentado)', optE, false)}
                            </div>
                        </div>
                        <div class="admin-form-section">
                            ${this.createSelect('generic-correct-ans', 'Definir Respuesta Correcta (*)', [
                                { id: 0, name: 'Opción A' },
                                { id: 1, name: 'Opción B' },
                                { id: 2, name: 'Opción C' },
                                { id: 3, name: 'Opción D' },
                                ...(this.currentItem?.target?.toUpperCase() === 'RESIDENTADO' ? [{ id: 4, name: 'Opción E' }] : [])
                            ], correctAns, false)}
                        </div>
                    </fieldset>
                    ${this.createFormGroup('textarea', 'generic-explanation', 'Explicación (Opcional)', this.formatPlainTextToHtml(this.currentItem?.explanation || ''), false)}

                    ${this.createImageUploadGroup('generic-image', 'Imagen de ENUNCIADO (Opcional)', this.currentItem?.image_url || '')}
                    <div id="generic-explanation-image-upload-group" style="display: block;">
                        ${this.createImageUploadGroup('generic-explanation-image', 'Imagen de EXPLICACIÓN (GCS o Local)', this.currentItem?.explanation_image_url || '')}
                    </div>
                `;

                setTimeout(() => {
                    const domainSelect = document.getElementById('generic-domain');
                    if (domainSelect) {
                        domainSelect.onchange = (e) => this.handleDomainChangeInModal(e.target.value);
                    }
                    const targetSelect = document.getElementById('generic-target');
                    if (targetSelect) {
                        this.handleQuestionTargetChange(targetSelect.value);
                    }
                    const txtQ = document.getElementById('generic-question-text');
                    const txtE = document.getElementById('generic-explanation');
                    if (txtQ) txtQ.rows = 3;
                    if (txtE) txtE.rows = 2;
                }, 0);
                break;
            }

            case 'case': {
                title.textContent = id ? 'Editar Casuística / Caso Clínico' : 'Nueva Casuística / Caso Clínico';
                if (id) {
                    this.currentItem = (this.allCases || []).find(c => String(c.id) === String(id));
                    if (!this.currentItem) {
                        try {
                            const caseRes = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/cases/${id}`);
                            if (caseRes.ok) this.currentItem = await caseRes.json();
                        } catch (err) {
                            console.warn('⚠️ No se pudo cargar casuística individual:', err);
                        }
                    }
                }

                const domains = [
                    { id: 'education', name: 'Educación Docente' },
                    { id: 'medicine', name: 'Salud Profesional' }
                ];

                fieldsHTML = `
                    <div class="admin-form-grid admin-form-grid-reverse">
                        ${this.createFormGroup('text', 'generic-code', 'Código Único (*)', this.currentItem?.code || '', true)}
                        ${this.createFormGroup('text', 'generic-title', 'Título de la Casuística (Opcional)', this.currentItem?.title || '', false)}
                    </div>
                    <div class="admin-form-grid admin-form-section">
                        ${this.createSelect('generic-domain', 'Dominio (*)', domains, this.currentItem?.domain || 'education', false)}
                        ${this.createFormGroup('text', 'generic-target', 'Examen / Target (Opcional)', this.currentItem?.target || '', false)}
                    </div>
                    <div class="admin-form-section">
                        ${this.createFormGroup('textarea', 'generic-description', 'Enunciado Común / Situación / Caso Clínico (*)', this.formatPlainTextToHtml(this.currentItem?.description_text || ''), false)}
                    </div>
                    <div class="admin-form-section">
                        ${this.createImageUploadGroup('generic-image', 'Imagen Adjunta (Opcional)', this.currentItem?.image_url || '')}
                    </div>
                `;
                break;
            }

            case 'bulk-question':
                title.textContent = 'Importación Inteligente de Preguntas';
                fieldsHTML = `
                    <div class="import-method-container">
                        <div class="import-method-card">
                            <div class="import-method-header">
                                <div class="import-icon-box json-icon"><i class="fas fa-code" aria-hidden="true"></i></div>
                                <span class="import-method-title">Editor JSON Directo</span>
                            </div>
                            <p class="import-method-desc">Pega el array JSON de preguntas curadas para inyección rápida sin archivos.</p>
                            <textarea id="generic-bulk-json" class="form-input admin-json-input" placeholder='[{"question_text": "...", "options": [...], ...}]'></textarea>
                        </div>

                        <div class="import-method-card">
                            <div class="import-method-header">
                                <div class="import-icon-box excel-icon"><i class="fas fa-file-excel" aria-hidden="true"></i></div>
                                <span class="import-method-title">Subida Masiva Excel / CSV</span>
                            </div>
                            <p class="import-method-desc">Sube tu archivo en formato Excel o CSV. Soporta preguntas individuales y vinculadas a casuísticas.</p>
                            <div class="import-method-actions">
                                <button type="button" class="btn-secondary" onclick="window.adminManager.downloadExcelTemplate()">
                                    <i class="fas fa-download" aria-hidden="true"></i> Plantilla
                                </button>
                                <input type="file" id="generic-bulk-file" accept=".xlsx, .xls, .csv" style="display:none;">
                                <button type="button" class="btn-primary" onclick="document.getElementById('generic-bulk-file').click()">
                                    <i class="fas fa-upload" aria-hidden="true"></i> Seleccionar Archivo
                                </button>
                            </div>
                            <small id="generic-bulk-file-info" class="admin-file-info"></small>
                        </div>
                    </div>
                `;
                setTimeout(() => {
                    const btn = document.getElementById('generic-save-btn');
                    if (btn) btn.innerHTML = '<i class="fas fa-rocket" aria-hidden="true"></i> Procesar Lote';
                }, 0);
                break;

            case 'bulk-case':
                title.textContent = 'Importación Masiva de Casuísticas / Casos Clínicos';
                fieldsHTML = `
                    <div class="import-method-container">
                        <div class="import-method-card">
                            <div class="import-method-header">
                                <div class="import-icon-box json-icon"><i class="fas fa-code" aria-hidden="true"></i></div>
                                <span class="import-method-title">Editor JSON Directo</span>
                            </div>
                            <p class="import-method-desc">Pega un array JSON de casuísticas o casos clínicos para inyección directa.</p>
                            <textarea id="generic-bulk-case-json" class="form-input admin-json-input" placeholder='[{"code": "CASO-01", "title": "CASO-01", "description_text": "...", "domain": "education", "target": "ASCENSO"}]'></textarea>
                        </div>

                        <div class="import-method-card">
                            <div class="import-method-header">
                                <div class="import-icon-box excel-icon"><i class="fas fa-file-excel" aria-hidden="true"></i></div>
                                <span class="import-method-title">Subida Masiva Excel / CSV</span>
                            </div>
                            <p class="import-method-desc">Sube tu archivo oficial con las situaciones o viñetas clínicas/pedagógicas.</p>
                            <div class="import-method-actions">
                                <button type="button" class="btn-secondary" onclick="window.adminManager.downloadCaseExcelTemplate()">
                                    <i class="fas fa-download" aria-hidden="true"></i> Plantilla
                                </button>
                                <input type="file" id="generic-bulk-case-file" accept=".xlsx, .xls, .csv" style="display:none;">
                                <button type="button" class="btn-primary" onclick="document.getElementById('generic-bulk-case-file').click()">
                                    <i class="fas fa-upload" aria-hidden="true"></i> Seleccionar Archivo
                                </button>
                            </div>
                            <small id="generic-bulk-case-file-info" class="admin-file-info"></small>
                        </div>
                    </div>
                `;
                setTimeout(() => {
                    const btn = document.getElementById('generic-save-btn');
                    if (btn) btn.innerHTML = '<i class="fas fa-rocket" aria-hidden="true"></i> Procesar Lote de Casos';
                    this.setupFileInputFeedback('generic-bulk-case-file', 'generic-bulk-case-file-info');
                }, 0);
                break;

            case 'bulletin': {
                title.textContent = id ? 'Editar Publicación del Boletín IA' : 'Nueva Publicación del Boletín IA';
                if (id) {
                    this.currentItem = (this.allBulletinItems || []).find(b => String(b.id) === String(id));
                    if (!this.currentItem) {
                        try {
                            const bRes = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/bulletin/${id}`);
                            if (bRes.ok) this.currentItem = await bRes.json();
                        } catch (err) {
                            console.warn('⚠️ No se pudo cargar publicación individual:', err);
                        }
                    }
                }

                const currentType = this.currentItem?.resource_type === 'paper' ? 'paper' : 'noticia';
                const isVisible = this.currentItem === null || this.currentItem === undefined || this.currentItem.visible !== false;

                fieldsHTML = `
                    <div class="admin-form-grid admin-form-section">
                        ${this.createSelect('generic-type', 'Tipo de Publicación (*)', ADMIN_BULLETIN_TYPES, currentType, false)}
                        <div class="switch-container">
                            <label for="generic-visible" class="switch-label">
                                <i class="fas fa-eye" aria-hidden="true"></i>
                                <span>
                                    <strong>Visible en Boletín IA</strong>
                                    <span class="switch-desc">Publicar de forma pública en /library</span>
                                </span>
                            </label>
                            <label class="switch-control">
                                <input type="checkbox" id="generic-visible" ${isVisible ? 'checked' : ''}>
                                <span class="switch-slider"></span>
                            </label>
                        </div>
                    </div>

                    <div class="admin-form-grid">
                        <div class="admin-form-full">
                            ${this.createFormGroup('text', 'generic-title', 'Título (*)', this.currentItem?.title || '', true)}
                        </div>
                        <div class="admin-form-full">
                            <div class="form-group">
                                <label for="generic-author">Autor o fuente</label>
                                <input type="text" id="generic-author" name="generic-author" value="${this.escapeHtml(this.currentItem?.author || '')}" placeholder="Autor, equipo investigador o medio de publicación">
                            </div>
                        </div>
                        <div class="admin-form-full">
                            ${this.createFormGroup('url', 'generic-url', 'Enlace externo a la publicación (*)', this.currentItem?.url || '', true)}
                        </div>
                        <div class="admin-form-full admin-form-section">
                            <label class="form-label" for="generic-content-html">Resumen editorial (opcional)</label>
                            <textarea id="generic-content-html" style="height: 320px;"></textarea>
                            <input type="hidden" id="hidden-content-html" name="generic-content-html" value="">
                        </div>
                    </div>
                    ${this.createImageUploadGroup('generic-image', 'Portada / Miniatura (Opcional)', this.currentItem?.image_url || '')}
                `;

                setTimeout(() => {
                    const btn = document.getElementById('generic-save-btn');
                    if (btn) {
                        btn.innerHTML = id
                            ? '<i class="fas fa-save" aria-hidden="true"></i> Guardar Cambios'
                            : '<i class="fas fa-plus" aria-hidden="true"></i> Publicar en Boletín';
                    }
                }, 0);
                break;
            }

            case 'student': {
                title.textContent = id ? 'Editar Alumno' : 'Añadir Alumno';
                if (id) this.currentItem = (this.allStudents || []).find(s => String(s.id) === String(id));

                const tiers = [
                    { id: 'free', name: 'Gratuito (Free)' },
                    { id: 'basic', name: 'Plan Básico' },
                    { id: 'advanced', name: 'Plan Avanzado' }
                ];

                const statuses = [
                    { id: 'pending', name: 'Pendiente / Sin plan' },
                    { id: 'active', name: 'Activo' },
                    { id: 'expired', name: 'Expirado' }
                ];

                let currentExpiresDate = '';
                const rawDate = this.currentItem?.subscriptionExpiresAt || this.currentItem?.subscription_expires_at;
                if (rawDate) {
                    try {
                        currentExpiresDate = new Date(rawDate).toISOString().substring(0, 10);
                    } catch (e) {
                        console.error('Error parseando fecha de expiración:', e);
                    }
                }

                const rawStatus = this.currentItem?.subscriptionStatus || this.currentItem?.subscription_status || 'pending';
                const normalizedStatus = rawStatus === 'inactive' ? 'pending' : rawStatus;

                fieldsHTML = this.createFormGroup('text', 'generic-name', 'Nombre del Alumno (*)', this.currentItem?.name || '', true)
                    + this.createFormGroup('email', 'generic-email', 'Email (*)', this.currentItem?.email || '', true)
                    + `<div class="admin-form-grid admin-form-section">
                        ${this.createSelect('generic-subscription-tier', 'Nivel de Membresía', tiers, this.currentItem?.subscriptionTier || this.currentItem?.subscription_tier || 'free', false)}
                        ${this.createSelect('generic-subscription-status', 'Estado de Suscripción', statuses, normalizedStatus, false)}
                    </div>`
                    + `<div class="admin-form-section">
                        ${this.createFormGroup('date', 'generic-subscription-expires-at', 'Fecha de Expiración', currentExpiresDate, false)}
                    </div>`;
                break;
            }

            case 'admin': {
                title.textContent = id ? 'Editar Administrador' : 'Añadir Administrador';
                if (id) this.currentItem = (this.allAdmins || []).find(a => String(a.id) === String(id));

                fieldsHTML = this.createFormGroup('text', 'generic-name', 'Nombre del Administrador (*)', this.currentItem?.name || '', true)
                    + this.createFormGroup('email', 'generic-email', 'Email de Google (*)', this.currentItem?.email || '', true)
                    + '<p class="admin-file-info">El usuario iniciará sesión con Google OAuth usando este correo y obtendrá privilegios administrativos.</p>';
                break;
            }

            default:
                throw new Error(`Tipo de modal no soportado: ${type}`);
        }

        fieldsContainer.innerHTML = fieldsHTML;
        this.hydrateImagePreviews(fieldsContainer);
        this.genericModal.style.display = 'flex';

        // Reactividad bidireccional entre tier, status y fecha de expiración para alumnos
        if (type === 'student') {
            const tierSelect = document.getElementById('generic-subscription-tier');
            const statusSelect = document.getElementById('generic-subscription-status');
            const expiresInput = document.getElementById('generic-subscription-expires-at');

            if (tierSelect && statusSelect && expiresInput) {
                const getFutureDate = (months) => {
                    const d = new Date();
                    d.setMonth(d.getMonth() + months);
                    const year = d.getFullYear();
                    const month = String(d.getMonth() + 1).padStart(2, '0');
                    const day = String(d.getDate()).padStart(2, '0');
                    return `${year}-${month}-${day}`;
                };

                tierSelect.addEventListener('change', () => {
                    const tier = tierSelect.value;
                    if (tier === 'basic') {
                        statusSelect.value = 'active';
                        expiresInput.value = getFutureDate(2);
                    } else if (tier === 'advanced') {
                        statusSelect.value = 'active';
                        expiresInput.value = getFutureDate(4);
                    } else if (tier === 'free') {
                        if (statusSelect.value === 'active') {
                            statusSelect.value = 'pending';
                        }
                        expiresInput.value = '';
                    }
                });

                statusSelect.addEventListener('change', () => {
                    const status = statusSelect.value;
                    const tier = tierSelect.value;
                    if (status === 'pending' || status === 'expired') {
                        tierSelect.value = 'free';
                        expiresInput.value = '';
                    } else if (status === 'active' && tier === 'free') {
                        tierSelect.value = 'basic';
                        expiresInput.value = getFutureDate(2);
                    }
                });
            }
        }

        // Inicializar TinyMCE para Boletín IA
        if (type === 'bulletin') {
            setTimeout(() => {
                if (window.tinymce?.get('generic-content-html')) {
                    window.tinymce.get('generic-content-html').remove();
                }
                if (window.tinymce) {
                    window.tinymce.init(this.getStandardTinyMCEConfig('#generic-content-html', {
                        height: 360,
                        placeholder: 'Escribe el resumen editorial aquí (puedes añadir imágenes, tablas y enlaces)...',
                        setup: (editor) => {
                            editor.on('init', () => {
                                if (this.currentItem?.content_html) {
                                    editor.setContent(this.resolveHtmlImageUrls(this.currentItem.content_html));
                                }
                            });
                            editor.on('change KeyUp', () => {
                                const hidden = document.getElementById('hidden-content-html');
                                if (hidden) hidden.value = editor.getContent();
                            });
                        }
                    }));
                }
                const hidden = document.getElementById('hidden-content-html');
                if (hidden) hidden.value = this.currentItem?.content_html || '';
            }, 0);
        }

        // Inicializar TinyMCE para Casuísticas
        if (type === 'case') {
            setTimeout(() => {
                if (window.tinymce?.get('generic-description')) {
                    window.tinymce.get('generic-description').remove();
                }
                if (window.tinymce) {
                    window.tinymce.init(this.getStandardTinyMCEConfig('#generic-description', {
                        height: 320,
                        placeholder: 'Escribe o pega el enunciado de la casuística (puedes pegar imágenes, tablas, etc.)...',
                        setup: (editor) => {
                            editor.on('init', () => {
                                if (this.currentItem?.description_text) {
                                    editor.setContent(this.resolveHtmlImageUrls(this.currentItem.description_text));
                                }
                            });
                            editor.on('change KeyUp', () => editor.save());
                        }
                    }));
                }
            }, 0);
        }

        // Inicializar TinyMCE para Preguntas y Explicaciones
        if (type === 'question') {
            setTimeout(() => {
                const richFields = [
                    { id: 'generic-question-text', placeholder: 'Enunciado de la pregunta (puedes pegar imágenes, tablas, etc.)...', val: this.currentItem?.question_text },
                    { id: 'generic-explanation', placeholder: 'Explicación pedagógica / médica detallada...', val: this.currentItem?.explanation }
                ];
                richFields.forEach((field) => {
                    if (window.tinymce?.get(field.id)) {
                        window.tinymce.get(field.id).remove();
                    }
                    if (window.tinymce) {
                        window.tinymce.init(this.getStandardTinyMCEConfig(`#${field.id}`, {
                            height: 250,
                            placeholder: field.placeholder,
                            setup: (editor) => {
                                editor.on('init', () => {
                                    if (field.val) {
                                        editor.setContent(this.resolveHtmlImageUrls(field.val));
                                    }
                                });
                                editor.on('change KeyUp', () => editor.save());
                            }
                        }));
                    }
                });
            }, 0);
        }

        this.setupFileInputFeedback('generic-image-file', 'generic-image-file-info');
        this.setupFileInputFeedback('generic-explanation-image-file', 'generic-explanation-image-file-info');
        this.setupFileInputFeedback('generic-bulk-file', 'generic-bulk-file-info');
    }

    setupFileInputFeedback(inputId, infoId) {
        const input = document.getElementById(inputId);
        const info = document.getElementById(infoId);
        if (!input || !info) return;

        input.onchange = () => {
            if (input.files && input.files.length > 0) {
                info.replaceChildren();
                const icon = document.createElement('i');
                icon.className = 'fas fa-check-circle';
                icon.style.color = 'var(--success)';
                const label = document.createElement('span');
                label.textContent = ` Archivo listo: ${input.files[0].name} (Se ignorará el texto)`;
                info.append(icon, label);
                info.style.color = 'var(--success)';
            }
        };
    }

    closeGenericModal() {
        if (typeof window !== 'undefined' && window.tinymce) {
            ['generic-question-text', 'generic-explanation', 'generic-description', 'generic-content-html'].forEach((editorId) => {
                const editor = window.tinymce.get(editorId);
                if (editor) editor.remove();
            });
        }
        if (this.genericModal) {
            this.genericModal.style.display = 'none';
        }
        const fieldsContainer = document.getElementById('generic-form-fields');
        if (fieldsContainer) fieldsContainer.innerHTML = '';
    }

    // =========================================================================
    // HELPERS DE FORMULARIO, IMÁGENES Y TINYMCE
    // =========================================================================

    resolveHtmlImageUrls(html) {
        return typeof window.resolveHtmlMediaUrls === 'function' ? window.resolveHtmlMediaUrls(html) : (html || '');
    }

    formatPlainTextToHtml(text) {
        if (!text) return '';
        if (typeof text === 'string' && text.trimStart().startsWith('<')) {
            return text;
        }
        const clean = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        return clean
            .split(/\n\n+/)
            .map(p => {
                const pClean = p.trim().replace(/\n/g, '<br>');
                return pClean ? `<p>${pClean}</p>` : '';
            })
            .filter(Boolean)
            .join('');
    }

    createFormGroup(type, id, label, value = '', required = false) {
        const req = required ? 'required' : '';
        const escapedValue = this.escapeHtml(value);
        const inputHTML = type === 'textarea'
            ? `<textarea id="${id}" name="${id}" ${req}>${escapedValue}</textarea>`
            : `<input type="${type}" id="${id}" name="${id}" value="${escapedValue}" ${req}>`;
        return `<div class="form-group"><label for="${id}">${label}</label>${inputHTML}</div>`;
    }

    createSelect(id, label, options, selectedValue, optional = false) {
        let optionsHTML = optional ? '<option value="">-- Ninguno --</option>' : '';
        optionsHTML += options
            .map(opt => `<option value="${this.escapeHtml(opt.id)}" ${opt.id === selectedValue ? 'selected' : ''}>${this.escapeHtml(opt.name)}</option>`)
            .join('');
        return `<div class="form-group"><label for="${id}">${label}</label><select id="${id}">${optionsHTML}</select></div>`;
    }

    escapeHtml(str) {
        return safeAdminHtml(str);
    }

    getStandardTinyMCEConfig(selector, options = {}) {
        const height = options.height || 260;
        const placeholder = options.placeholder || 'Escribe aquí (puedes pegar imágenes, tablas, etc.)...';
        const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
        const bodyTextColor = isDark ? '#f8fafc' : '#0f172a';
        const bodyBgColor = isDark ? '#121212' : '#ffffff';
        const tableBorderColor = isDark ? '#475569' : '#cbd5e1';
        const tableHeaderBg = isDark ? '#334155' : '#f1f5f9';
        const tableHeaderColor = isDark ? '#ffffff' : '#0f172a';

        return {
            entity_encoding: 'raw',
            selector,
            height,
            menubar: options.menubar !== undefined ? options.menubar : 'edit insert view format table tools help',
            plugins: [
                'advlist', 'autolink', 'lists', 'link', 'image', 'charmap', 'preview',
                'anchor', 'searchreplace', 'visualblocks', 'code', 'fullscreen',
                'insertdatetime', 'media', 'table', 'help', 'wordcount'
            ],
            toolbar: options.toolbar || 'undo redo | blocks | bold italic underline | alignleft aligncenter alignright | bullist numlist | table image link | removeformat | code help',
            skin: isDark ? 'oxide-dark' : 'oxide',
            content_css: isDark ? 'dark' : 'default',
            branding: false,
            promotion: false,
            automatic_uploads: false,
            images_upload_handler: async (blobInfo) => {
                const blob = blobInfo.blob();
                if (blob.size > 4 * 1024 * 1024) {
                    throw new Error('La imagen supera 4 MB. Reduce su tamaño antes de guardar.');
                }
                const form = new FormData();
                form.append('file', blob, blobInfo.filename());
                const response = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/upload-editor`, {
                    method: 'POST',
                    body: form
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || !result.location) {
                    throw new Error(result.error || 'No se pudo subir la imagen. El contenido sigue en el editor.');
                }
                return result.location;
            },
            paste_data_images: true,
            file_picker_types: 'image',
            file_picker_callback: (callback, value, meta) => {
                if (meta.filetype === 'image') {
                    const input = document.createElement('input');
                    input.setAttribute('type', 'file');
                    input.setAttribute('accept', 'image/*');
                    input.onchange = function () {
                        const file = this.files[0];
                        if (file) {
                            const reader = new FileReader();
                            reader.onload = function () {
                                callback(reader.result, { alt: file.name });
                            };
                            reader.readAsDataURL(file);
                        }
                    };
                    input.click();
                }
            },
            relative_urls: false,
            remove_script_host: false,
            convert_urls: false,
            placeholder,
            content_style: `body { font-family:Inter,Helvetica,Arial,sans-serif; font-size:14px; color: ${bodyTextColor}; background-color: ${bodyBgColor}; padding: 10px; } table { border-collapse: collapse; width: 100%; margin-bottom: 10px; } table th, table td { border: 1px solid ${tableBorderColor}; padding: 8px; } table th { background-color: ${tableHeaderBg}; color: ${tableHeaderColor}; }`,
            setup: (editor) => {
                if (typeof options.setup === 'function') {
                    options.setup(editor);
                }
                editor.on('change KeyUp', () => editor.save());
            }
        };
    }

    createImageUploadGroup(id, label, value = '') {
        const escapedValue = this.escapeHtml(value);
        const safeExternalUrl = this.getSafeExternalImageUrl(value);
        const escapedPreviewUrl = this.escapeHtml(safeExternalUrl || '');

        return `
            <div class="form-group image-upload-group" data-image-upload-id="${this.escapeHtml(id)}">
                <label for="${id}-url">
                    <i class="fas fa-image" aria-hidden="true"></i> ${label}
                </label>

                <input type="hidden" id="${id}-delete-flag" value="false">

                <div class="image-upload-actions">
                    <input type="text" id="${id}-url" name="${id}-url" value="${escapedValue}"
                        placeholder="Ruta GCS o URL externa"
                        oninput="window.adminManager.updateLivePreview('${id}')">

                    <button type="button" class="remove-img-btn" title="Eliminar Imagen" onclick="window.adminManager.removeImage('${id}')">
                        <i class="fas fa-trash-alt" aria-hidden="true"></i>
                    </button>

                    <input type="file" id="${id}-file" name="${id}-file" style="display: none;" accept="image/*">
                    <button type="button" class="upload-img-btn" onclick="document.getElementById('${id}-file').click()">
                        <i class="fas fa-upload" aria-hidden="true"></i> <span class="hide-mobile">Subir Local</span>
                    </button>
                </div>

                <div id="${id}-preview-container" class="admin-image-preview" style="display: ${safeExternalUrl ? 'block' : 'none'};">
                    <small>Vista previa</small>
                    <img id="${id}-preview-img" src="${escapedPreviewUrl}" alt="Vista previa de la imagen"
                        onerror="this.parentElement.style.display='none'">
                </div>

                <small id="${id}-file-info" class="admin-file-info">
                    Si subes un archivo local, este tendrá prioridad.
                </small>
            </div>
        `;
    }

    removeImage(id) {
        const flag = document.getElementById(`${id}-delete-flag`);
        const urlInput = document.getElementById(`${id}-url`);
        const fileInput = document.getElementById(`${id}-file`);
        const preview = document.getElementById(`${id}-preview-container`);
        const info = document.getElementById(`${id}-file-info`);

        if (flag) flag.value = 'true';
        if (urlInput) urlInput.value = '';
        if (fileInput) fileInput.value = '';
        if (preview) preview.style.display = 'none';

        const previewImg = document.getElementById(`${id}-preview-img`);
        this.revokePreviewObjectUrl(previewImg);

        if (info) {
            info.innerHTML = '<i class="fas fa-trash" style="color: var(--danger);"></i> Imagen marcada para eliminar al guardar.';
            info.style.color = 'var(--danger)';
        }
    }

    updateLivePreview(id) {
        if (this.previewTimer) clearTimeout(this.previewTimer);
        this.previewTimer = setTimeout(async () => {
            const urlInput = document.getElementById(`${id}-url`);
            const previewContainer = document.getElementById(`${id}-preview-container`);
            const previewImg = document.getElementById(`${id}-preview-img`);

            if (!urlInput || !previewImg || !previewContainer) return;

            const value = urlInput.value.trim();
            if (!value || value.length < 4 || !value.includes('.')) {
                previewContainer.style.display = 'none';
                return;
            }

            await this.loadImagePreview(id, value);
        }, 750);
    }

    hydrateImagePreviews(root) {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        root.querySelectorAll('.image-upload-group[data-image-upload-id]').forEach((group) => {
            const id = group.dataset.imageUploadId;
            const value = document.getElementById(`${id}-url`)?.value?.trim();
            if (value) this.loadImagePreview(id, value);
        });
    }

    getSafeExternalImageUrl(value) {
        if (!value) return null;
        try {
            const url = new URL(value);
            if (!['http:', 'https:'].includes(url.protocol)) return null;
            return (typeof window !== 'undefined' && typeof window.resolveImageUrl === 'function')
                ? window.resolveImageUrl(url.href)
                : url.href;
        } catch {
            return null;
        }
    }

    revokePreviewObjectUrl(previewImg) {
        if (previewImg?.dataset?.objectUrl) {
            URL.revokeObjectURL(previewImg.dataset.objectUrl);
            delete previewImg.dataset.objectUrl;
        }
    }

    async loadImagePreview(id, value) {
        const urlInput = document.getElementById(`${id}-url`);
        const previewContainer = document.getElementById(`${id}-preview-container`);
        const previewImg = document.getElementById(`${id}-preview-img`);
        if (!urlInput || !previewContainer || !previewImg || urlInput.value.trim() !== value) return;

        let previewUrl = this.getSafeExternalImageUrl(value);
        let objectUrl = null;
        try {
            if (!previewUrl) {
                const response = await window.NetworkService.fetch(
                    `${window.AppConfig.API_URL}/api/media/preview?path=${encodeURIComponent(value)}`
                );
                if (!response.ok) throw new Error(`Vista previa no disponible (${response.status})`);
                objectUrl = URL.createObjectURL(await response.blob());
                previewUrl = objectUrl;
            }

            const tempImg = new Image();
            tempImg.onload = () => {
                if (urlInput.value.trim() !== value) {
                    if (objectUrl) URL.revokeObjectURL(objectUrl);
                    return;
                }
                this.revokePreviewObjectUrl(previewImg);
                previewImg.src = previewUrl;
                if (objectUrl) previewImg.dataset.objectUrl = objectUrl;
                previewContainer.style.display = 'block';
            };
            tempImg.onerror = () => {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                if (urlInput.value.trim() === value) previewContainer.style.display = 'none';
            };
            tempImg.src = previewUrl;
        } catch {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            if (urlInput.value.trim() === value) previewContainer.style.display = 'none';
        }
    }

    // =========================================================================
    // PERSISTENCIA (GUARDAR / ELIMINAR / BULK)
    // =========================================================================

    async saveGenericForm() {
        if (typeof window !== 'undefined' && window.tinymce) {
            window.tinymce.triggerSave();
        }

        const type = this.genericForm.dataset.type;
        const id = this.genericForm.dataset.id;
        const method = id ? 'PUT' : 'POST';

        const endpointMap = {
            question: id ? `/api/admin/question/${id}` : '/api/admin/question',
            case: id ? `/api/admin/cases/${id}` : '/api/admin/cases',
            bulletin: id ? `/api/admin/bulletin/${id}` : '/api/admin/bulletin',
            student: id ? `/api/students/${id}` : '/api/students',
            admin: id ? `/api/admins/${id}` : '/api/admins'
        };
        const url = endpointMap[type] ? `${window.AppConfig.API_URL}${endpointMap[type]}` : '';

        let body = {};

        const saveBtn = document.getElementById('generic-save-btn');
        const originalBtnText = saveBtn ? saveBtn.innerHTML : 'Guardar';
        if (saveBtn) {
            saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Guardando...';
            saveBtn.disabled = true;
        }

        try {
            // Subida diferida de imágenes pegadas en TinyMCE antes de persistir
            const editorIds = {
                question: ['generic-question-text', 'generic-explanation'],
                case: ['generic-description'],
                bulletin: ['generic-content-html']
            }[type] || [];

            for (const editorId of editorIds) {
                const editor = window.tinymce?.get(editorId);
                if (!editor) continue;
                const uploaded = await editor.uploadImages();
                if (uploaded?.some(item => item.status === false) || /<img\b[^>]*\bsrc=["'](?:data:|blob:)/i.test(editor.getContent())) {
                    throw new Error('Quedan imágenes sin subir. Revisa el editor antes de guardar.');
                }
                editor.save();
                if (editorId === 'generic-content-html') {
                    const hidden = document.getElementById('hidden-content-html');
                    if (hidden) hidden.value = editor.getContent();
                }
            }

            switch (type) {
                case 'student': {
                    const expiresAtVal = document.getElementById('generic-subscription-expires-at').value;
                    body = {
                        name: document.getElementById('generic-name').value.trim(),
                        email: document.getElementById('generic-email').value.trim(),
                        subscriptionTier: document.getElementById('generic-subscription-tier').value,
                        subscriptionStatus: document.getElementById('generic-subscription-status').value,
                        subscriptionExpiresAt: expiresAtVal || null
                    };
                    break;
                }

                case 'admin': {
                    body = {
                        name: document.getElementById('generic-name').value.trim(),
                        email: document.getElementById('generic-email').value.trim()
                    };
                    break;
                }

                case 'bulletin': {
                    const resourceType = document.getElementById('generic-type').value;
                    if (!['noticia', 'paper'].includes(resourceType)) {
                        throw new Error('El Boletín IA solo admite publicaciones de tipo Noticia o Paper.');
                    }

                    const formData = new FormData();
                    formData.append('title', document.getElementById('generic-title').value.trim());
                    formData.append('author', document.getElementById('generic-author').value.trim());
                    formData.append('url', document.getElementById('generic-url').value.trim());
                    formData.append('resource_type', resourceType);
                    formData.append('publish_in_bulletin', 'true');
                    formData.append('visible', String(document.getElementById('generic-visible').checked));
                    formData.append('is_premium', 'false');
                    formData.append('open_directly', 'true');
                    formData.append('content_html', document.getElementById('hidden-content-html')?.value || '');

                    const deleteImageFlag = document.getElementById('generic-image-delete-flag')?.value;
                    if (deleteImageFlag === 'true') {
                        formData.append('deleteImage', 'true');
                    }

                    const fileInput = document.getElementById('generic-image-file');
                    const urlInput = document.getElementById('generic-image-url');
                    if (fileInput && fileInput.files[0]) {
                        formData.append('coverImage', fileInput.files[0]);
                    } else if (urlInput && urlInput.value.trim()) {
                        formData.append('image_url', urlInput.value.trim());
                    }
                    body = formData;
                    break;
                }

                case 'question': {
                    const qTarget = document.getElementById('generic-target').value;
                    const caseIdVal = document.getElementById('generic-case-id')?.value || null;
                    const caseOrderVal = document.getElementById('generic-case-order')?.value
                        ? parseInt(document.getElementById('generic-case-order').value, 10)
                        : null;

                    const qData = {
                        question_text: document.getElementById('generic-question-text').value,
                        domain: document.getElementById('generic-domain').value,
                        target: qTarget,
                        career: (qTarget !== 'N/A') ? (document.getElementById('generic-career')?.value || null) : null,
                        topic: document.getElementById('generic-topic').value,
                        subtopic: document.getElementById('generic-subtopic')?.value || null,
                        case_id: caseIdVal || null,
                        case_order: caseIdVal ? (caseOrderVal || 1) : null,
                        difficulty: this.currentItem?.difficulty || 'Senior',
                        options: (qTarget === 'RESIDENTADO')
                            ? [
                                document.getElementById('generic-opt0').value,
                                document.getElementById('generic-opt1').value,
                                document.getElementById('generic-opt2').value,
                                document.getElementById('generic-opt3').value,
                                document.getElementById('generic-opt4').value
                            ]
                            : (['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(qTarget))
                                ? [
                                    document.getElementById('generic-opt0').value,
                                    document.getElementById('generic-opt1').value,
                                    document.getElementById('generic-opt2').value
                                ]
                                : [
                                    document.getElementById('generic-opt0').value,
                                    document.getElementById('generic-opt1').value,
                                    document.getElementById('generic-opt2').value,
                                    document.getElementById('generic-opt3').value
                                ],
                        correct_answer: parseInt(document.getElementById('generic-correct-ans').value, 10),
                        explanation: document.getElementById('generic-explanation').value
                    };

                    const questionFormData = new FormData();
                    Object.keys(qData).forEach((key) => {
                        questionFormData.append(key, key === 'options' ? JSON.stringify(qData[key]) : qData[key]);
                    });

                    const qImageFile = document.getElementById('generic-image-file');
                    const qImageUrl = document.getElementById('generic-image-url');
                    const qDeleteFlag = document.getElementById('generic-image-delete-flag');

                    if (qImageFile && qImageFile.files[0]) {
                        questionFormData.append('questionImage', qImageFile.files[0]);
                    } else if (qImageUrl && qImageUrl.value.trim()) {
                        questionFormData.append('image_url', qImageUrl.value.trim());
                    } else if (method === 'PUT') {
                        if (qDeleteFlag && qDeleteFlag.value === 'true') {
                            questionFormData.append('deleteQuestionImage', 'true');
                            questionFormData.append('image_url', '');
                        } else {
                            questionFormData.append('image_url', qImageUrl?.value || '');
                        }
                    }

                    const explImageFile = document.getElementById('generic-explanation-image-file');
                    const explImageUrl = document.getElementById('generic-explanation-image-url');
                    const explDeleteFlag = document.getElementById('generic-explanation-image-delete-flag');

                    if (explImageFile && explImageFile.files[0]) {
                        questionFormData.append('explanationImage', explImageFile.files[0]);
                    } else if (explImageUrl && explImageUrl.value.trim()) {
                        questionFormData.append('explanation_image_url', explImageUrl.value.trim());
                    } else if (method === 'PUT') {
                        if (explDeleteFlag && explDeleteFlag.value === 'true') {
                            questionFormData.append('deleteExplanationImage', 'true');
                            questionFormData.append('explanation_image_url', '');
                        } else {
                            questionFormData.append('explanation_image_url', explImageUrl?.value || '');
                        }
                    }

                    body = questionFormData;
                    break;
                }

                case 'case': {
                    const descVal = window.tinymce?.get('generic-description')
                        ? window.tinymce.get('generic-description').getContent()
                        : (document.getElementById('generic-description')?.value || '');

                    const rawTitle = document.getElementById('generic-title')?.value?.trim() || '';
                    const caseCode = document.getElementById('generic-code')?.value?.trim() || '';
                    const caseTitle = rawTitle !== '' ? rawTitle : (caseCode || 'Caso General');

                    const caseFormData = new FormData();
                    caseFormData.append('code', caseCode);
                    caseFormData.append('title', caseTitle);
                    caseFormData.append('domain', document.getElementById('generic-domain')?.value || 'education');
                    caseFormData.append('target', document.getElementById('generic-target')?.value || '');
                    caseFormData.append('topic', 'General');
                    caseFormData.append('description_text', descVal);

                    const fileInput = document.getElementById('generic-image-file');
                    const urlInput = document.getElementById('generic-image-url');
                    const deleteImgFlag = document.getElementById('generic-image-delete-flag');

                    if (fileInput && fileInput.files[0]) {
                        caseFormData.append('coverImage', fileInput.files[0]);
                    } else if (urlInput && urlInput.value.trim()) {
                        caseFormData.append('image_url', urlInput.value.trim());
                    } else if (method === 'PUT' && deleteImgFlag && deleteImgFlag.value === 'true') {
                        caseFormData.append('deleteImage', 'true');
                        caseFormData.append('image_url', '');
                    }

                    body = caseFormData;
                    break;
                }

                case 'bulk-question': {
                    const jsonInput = document.getElementById('generic-bulk-json');
                    const fileInput = document.getElementById('generic-bulk-file');

                    if (jsonInput && jsonInput.value.trim()) {
                        try {
                            body = JSON.parse(jsonInput.value.trim());
                            if (!Array.isArray(body)) throw new Error('El JSON debe ser un array de objetos.');
                        } catch (err) {
                            throw new Error(`Error en formato JSON: ${err.message}`);
                        }
                    } else if (fileInput && fileInput.files.length) {
                        body = await this._parseQuestionSpreadsheet(fileInput.files[0]);
                    } else {
                        throw new Error('Por favor pega el JSON o selecciona un archivo Excel/CSV.');
                    }

                    const bulkRes = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/questions/bulk`, {
                        method: 'POST',
                        body: JSON.stringify(body)
                    });
                    const bulkData = await bulkRes.json().catch(() => ({}));
                    if (!bulkRes.ok) throw new Error(bulkData.error || 'Error al inyectar lote.');

                    await window.confirmationModal.showAlert(`¡Éxito! ${bulkData.message}`, 'Inyección Completada');
                    this.closeGenericModal();
                    await this.refreshEntityByType('bulk-question');
                    return;
                }

                case 'bulk-case': {
                    const jsonInput = document.getElementById('generic-bulk-case-json');
                    const fileInput = document.getElementById('generic-bulk-case-file');

                    if (jsonInput && jsonInput.value.trim()) {
                        try {
                            body = JSON.parse(jsonInput.value.trim());
                            if (!Array.isArray(body)) throw new Error('El JSON debe ser un array de objetos.');
                        } catch (err) {
                            throw new Error(`Error en formato JSON: ${err.message}`);
                        }
                    } else if (fileInput && fileInput.files.length) {
                        body = await this._parseCaseSpreadsheet(fileInput.files[0]);
                    } else {
                        throw new Error('Por favor pega el JSON o selecciona un archivo Excel/CSV.');
                    }

                    const bulkRes = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/cases/bulk`, {
                        method: 'POST',
                        body: JSON.stringify(body)
                    });
                    const bulkData = await bulkRes.json().catch(() => ({}));
                    if (!bulkRes.ok) throw new Error(bulkData.error || 'Error al inyectar lote de casuísticas.');

                    await window.confirmationModal.showAlert(`¡Éxito! ${bulkData.message}`, 'Casuísticas Inyectadas');
                    this.closeGenericModal();
                    await this.refreshCases();
                    return;
                }

                default:
                    throw new Error(`Tipo de entidad no manejado: ${type}`);
            }

            if (method === 'PUT' && id && !(body instanceof FormData)) {
                body.id = id;
            }

            // Respetar límite de carga Serverless (< 4 MB con margen para cabeceras multipart)
            const requestBytes = body instanceof FormData
                ? Array.from(body.values()).reduce((sum, value) => sum + (value instanceof Blob ? value.size : new Blob([value]).size) + 1024, 0)
                : new Blob([JSON.stringify(body)]).size;
            if (requestBytes > 4 * 1024 * 1024) {
                throw new Error('El formulario supera 4 MB. Reduce los archivos adjuntos o divide la importación. El contenido sigue disponible para editar.');
            }

            const response = await window.NetworkService.fetch(url, {
                method,
                body: (body instanceof FormData) ? body : JSON.stringify(body)
            });

            let responseData = {};
            const contentType = response.headers?.get('content-type') || '';
            if (contentType.includes('application/json')) {
                responseData = await response.json().catch(() => ({}));
            }

            if (!response.ok) {
                throw new Error(responseData.error || responseData.message || `Error ${response.status} al guardar ${type}`);
            }

            const successMessage = (type === 'student' && method === 'POST')
                ? '¡Alumno registrado con éxito! El usuario podrá ingresar directamente con su cuenta de Google.'
                : (type === 'admin' && method === 'POST')
                    ? '¡Administrador registrado con éxito! Podrá acceder con su cuenta de Google.'
                    : '¡Guardado con éxito!';
            await window.confirmationModal.showAlert(successMessage, 'Éxito');

            this.closeGenericModal();
            await this.refreshEntityByType(type);
        } catch (error) {
            if (error.message === 'Unauthorized') return;
            console.error(`❌ Error guardando ${type}:`, error);
            await window.confirmationModal.showAlert(`Error al guardar: ${error.message}`, 'Error');
        } finally {
            if (saveBtn) {
                saveBtn.innerHTML = originalBtnText;
                saveBtn.disabled = false;
            }
        }
    }

    _parseQuestionSpreadsheet(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    if (typeof window.XLSX === 'undefined') {
                        throw new Error('La librería procesadora de Excel no ha cargado completamente. Intenta recargar la página.');
                    }
                    const workbook = window.XLSX.read(data, { type: 'array' });
                    const sheet = workbook.Sheets[workbook.SheetNames[0]];
                    const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1 });
                    if (rows.length < 2) throw new Error('El archivo está vacío o solo contiene la fila de encabezados.');

                    const parsed = rows.slice(1).filter(row => row.length > 0 && row[0]).map((cols) => {
                        const targetVal = cols[2] ? String(cols[2]).trim().toUpperCase() : '';
                        return {
                            question_text: String(cols[0] || '').trim(),
                            domain: String(cols[1] || 'medicine').trim(),
                            target: cols[2] ? String(cols[2]).trim() : null,
                            career: cols[3] ? String(cols[3]).trim() : null,
                            topic: String(cols[4] || '').trim(),
                            difficulty: cols[5] ? String(cols[5]).trim() : 'Senior',
                            options: (targetVal === 'RESIDENTADO')
                                ? [0, 1, 2, 3, 4].map(idx => String(cols[6 + idx] || `Opción ${String.fromCharCode(65 + idx)}`).trim())
                                : (['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(targetVal))
                                    ? [0, 1, 2].map(idx => String(cols[6 + idx] || `Opción ${String.fromCharCode(65 + idx)}`).trim())
                                    : [0, 1, 2, 3].map(idx => String(cols[6 + idx] || `Opción ${String.fromCharCode(65 + idx)}`).trim()),
                            correct_answer: parseInt(cols[11] || 0, 10),
                            explanation: cols[12] ? String(cols[12]).trim() : null,
                            image_url: cols[13] ? String(cols[13]).trim() : null,
                            subtopic: cols[14] ? String(cols[14]).trim() : null,
                            explanation_image_url: cols[15] ? String(cols[15]).trim() : null,
                            codigo_caso: cols[16] ? String(cols[16]).trim() : null,
                            titulo_caso: cols[17] ? String(cols[17]).trim() : null,
                            enunciado_caso: cols[18] ? String(cols[18]).trim() : null,
                            imagen_caso: cols[19] ? String(cols[19]).trim() : null,
                            orden_caso: cols[20] && !Number.isNaN(parseInt(cols[20], 10)) ? parseInt(cols[20], 10) : null
                        };
                    }).filter(Boolean);

                    if (parsed.length === 0) throw new Error('No se encontraron preguntas válidas en el documento.');
                    resolve(parsed);
                } catch (err) {
                    reject(new Error(`Error parseando archivo: ${err.message}`));
                }
            };
            reader.onerror = () => reject(new Error('Error leyendo el archivo desde el disco.'));
            reader.readAsArrayBuffer(file);
        });
    }

    _parseCaseSpreadsheet(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    if (typeof window.XLSX === 'undefined') {
                        throw new Error('La librería procesadora de Excel no ha cargado completamente. Intenta recargar la página.');
                    }
                    const workbook = window.XLSX.read(data, { type: 'array' });
                    const sheet = workbook.Sheets[workbook.SheetNames[0]];
                    const rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1 });
                    if (rows.length < 2) throw new Error('El archivo está vacío o solo contiene la fila de encabezados.');

                    const parsed = rows.slice(1).filter(row => row.length > 0 && row[0]).map((cols) => ({
                        code: String(cols[0] || '').trim(),
                        title: cols[1] ? String(cols[1]).trim() : String(cols[0] || '').trim(),
                        description_text: cols[2] ? String(cols[2]).trim() : '',
                        domain: cols[3] ? String(cols[3]).trim().toLowerCase() : 'education',
                        target: cols[4] ? String(cols[4]).trim() : 'N/A',
                        topic: cols[5] ? String(cols[5]).trim() : 'General',
                        image_url: cols[6] ? String(cols[6]).trim() : null
                    })).filter(Boolean);

                    if (parsed.length === 0) throw new Error('No se encontraron casuísticas válidas en el documento.');
                    resolve(parsed);
                } catch (err) {
                    reject(new Error(`Error parseando archivo: ${err.message}`));
                }
            };
            reader.onerror = () => reject(new Error('Error leyendo el archivo desde el disco.'));
            reader.readAsArrayBuffer(file);
        });
    }

    async handleDelete(type, id) {
        const typeLabels = {
            question: 'pregunta',
            case: 'casuística',
            bulletin: 'publicación del Boletín IA',
            student: 'alumno',
            admin: 'administrador'
        };
        const label = typeLabels[type] || type;

        if (!await window.confirmationModal.show(`¿Estás seguro de que quieres eliminar este elemento (${label})? Esta acción no se puede deshacer.`, 'Eliminar Elemento', 'Eliminar', 'Cancelar')) {
            return;
        }

        try {
            const deleteMap = {
                question: `/api/admin/question/${id}`,
                case: `/api/admin/cases/${id}`,
                bulletin: `/api/admin/bulletin/${id}`,
                student: `/api/students/${id}`,
                admin: `/api/admins/${id}`
            };
            if (!deleteMap[type]) throw new Error(`Tipo de entidad no soportado: ${type}`);

            const response = await window.NetworkService.fetch(`${window.AppConfig.API_URL}${deleteMap[type]}`, {
                method: 'DELETE'
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `Error al eliminar ${label}`);
            }

            await window.confirmationModal.showAlert('Elemento eliminado con éxito.', 'Éxito');
            await this.refreshEntityByType(type);
        } catch (error) {
            if (error.message === 'Unauthorized') return;
            console.error(`❌ Error eliminando ${type}:`, error);
            await window.confirmationModal.showAlert(`Error al eliminar: ${error.message}`, 'Error');
        }
    }

    async handleResetPassword(userId) {
        const user = (this.allStudents || []).find(s => s.id === userId)
            || (this.allAdmins || []).find(a => a.id === userId);
        const userName = user ? user.name : 'este usuario';
        await window.confirmationModal.showAlert(
            `Hub Academia utiliza autenticación exclusiva mediante Google OAuth. ${userName} puede acceder directamente haciendo clic en "Continuar con Google" con su correo vinculado, por lo que no requiere contraseñas locales ni restablecimiento manual.`,
            'Autenticación Google OAuth'
        );
    }

    // =========================================================================
    // PLANTILLAS EXCEL (PREGUNTAS Y CASUÍSTICAS)
    // =========================================================================

    downloadExcelTemplate() {
        if (typeof window.XLSX === 'undefined') {
            window.confirmationModal?.showAlert('No se cargaron los recursos para descargar el excel. Refresca la página.', 'Descarga de Plantilla');
            return;
        }

        const wsData = [
            [
                'PREGUNTA (*)', 'DOMINIO (medicine/education)', 'TARGET (ENAM/SERUMS/RESIDENTADO/ASCENSO/NOMBRAMIENTO)',
                'CARRERA / MODALIDAD (Solo SERUMS o Educación)', 'AREA_ESTUDIO / EJE TEMÁTICO (OPCIONAL)',
                'DIFICULTAD (Senior)', 'OPCION_A (*)', 'OPCION_B (*)', 'OPCION_C (*)',
                'OPCION_D (Vacío en Educación)', 'OPCION_E (Solo RESIDENTADO)',
                'INDEX_CORRECTA (0=A, 1=B, 2=C, 3=D, 4=E) (*)', 'EXPLICACION',
                'URL_IMAGEN_ENUNCIADO', 'SUBTEMA (OPCIONAL)', 'URL_IMAGEN_EXPLICACION',
                'CODIGO_CASO (Opcional)', 'TITULO_CASO (Opcional)', 'ENUNCIADO_CASO (Opcional)',
                'IMAGEN_CASO (Opcional)', 'ORDEN_CASO (Opcional)'
            ],
            [
                'Paciente varón de 65 años acude por dolor torácico opresivo...', 'medicine', 'ENAM', 'Medicina Humana',
                'Cardiología', 'Senior', 'Infarto agudo de miocardio', 'Pericarditis aguda', 'Disección aórtica', 'Reflujo gastroesofágico', '',
                0, 'El dolor opresivo retroesternal típico sugiere síndrome coronario agudo.', '', 'Cardiopatía isquémica', '', '', '', '', '', ''
            ]
        ];

        const ws = window.XLSX.utils.aoa_to_sheet(wsData);
        ws['!cols'] = [
            { wch: 45 }, { wch: 18 }, { wch: 22 }, { wch: 28 }, { wch: 24 },
            { wch: 14 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 24 },
            { wch: 20 }, { wch: 16 }, { wch: 40 }, { wch: 25 }, { wch: 20 },
            { wch: 25 }, { wch: 20 }, { wch: 30 }, { wch: 50 }, { wch: 25 }, { wch: 15 }
        ];

        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Plantilla_Preguntas');
        window.XLSX.writeFile(wb, 'HubAcademia_Plantilla_Banco_Preguntas.xlsx');
    }

    downloadCaseExcelTemplate() {
        if (typeof window.XLSX === 'undefined') {
            window.confirmationModal?.showAlert('No se cargaron los recursos para descargar el excel. Refresca la página.', 'Descarga de Plantilla');
            return;
        }

        const wsData = [
            [
                'CODIGO_CASO (*)', 'TITULO_CASO (Opcional - Si vacío toma el Código)',
                'ENUNCIADO_CASO / SITUACION (*)', 'DOMINIO (medicine/education)',
                'TARGET (ENAM/SERUMS/RESIDENTADO/ASCENSO/NOMBRAMIENTO)',
                'TOPIC / TEMA (General)', 'URL_IMAGEN_CASO (Opcional)'
            ],
            [
                'CASO-PED-01', 'CASO-PED-01',
                'Lactante de 18 meses es traído a emergencia por fiebre, disfonía, estridor inspiratorio y tos perruna de 2 días de evolución.',
                'medicine', 'ENAM', 'General', ''
            ],
            [
                'CASO-EBR-01', 'CASO-EBR-01',
                'En una sesión de aprendizaje de 4to de primaria, los estudiantes presentan dificultades para interpretar datos en un gráfico de barras.',
                'education', 'ASCENSO', 'General', ''
            ]
        ];

        const ws = window.XLSX.utils.aoa_to_sheet(wsData);
        ws['!cols'] = [
            { wch: 20 }, { wch: 35 }, { wch: 60 }, { wch: 15 }, { wch: 15 }, { wch: 25 }, { wch: 25 }
        ];

        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Plantilla_Casuisticas');
        window.XLSX.writeFile(wb, 'HubAcademia_Plantilla_Casuisticas.xlsx');
    }

    // =========================================================================
    // REACTIVIDAD DEL EDITOR DE PREGUNTAS
    // =========================================================================

    handleDomainChangeInModal(domain) {
        const targetSelect = document.getElementById('generic-target');
        const careerSelect = document.getElementById('generic-career');
        const explImageGroup = document.getElementById('generic-explanation-image-upload-group');
        const targetContainer = document.getElementById('generic-target-container');
        const careerWrapper = document.getElementById('generic-career-wrapper');

        const isTrivia = domain === 'GENERAL_TRIVIA';
        if (targetContainer) targetContainer.style.display = isTrivia ? 'none' : 'block';
        if (careerWrapper) careerWrapper.style.display = isTrivia ? 'none' : 'block';
        if (explImageGroup) explImageGroup.style.display = isTrivia ? 'none' : 'block';

        if (domain === 'education') {
            if (targetSelect) {
                targetSelect.innerHTML = `
                    <option value="NOMBRAMIENTO">NOMBRAMIENTO</option>
                    <option value="ASCENSO" selected>ASCENSO</option>
                    <option value="ACCESO_CARGOS">ACCESO A CARGOS</option>
                `;
            }
            if (careerSelect) {
                const currentVal = this.currentItem?.career || '';
                careerSelect.innerHTML = `
                    <option value="EBR - Inicial" ${currentVal === 'EBR - Inicial' ? 'selected' : ''}>EBR - Nivel Inicial</option>
                    <optgroup label="EBR - Nivel Primaria">
                        <option value="EBR - Primaria" ${currentVal === 'EBR - Primaria' ? 'selected' : ''}>EBR - Primaria (Regular)</option>
                        <option value="EBR Primaria Profesor de Innovación Pedagógica" ${currentVal === 'EBR Primaria Profesor de Innovación Pedagógica' ? 'selected' : ''}>EBR Primaria Profesor de Innovación Pedagógica</option>
                        <option value="EBR Primaria Educación Física" ${currentVal === 'EBR Primaria Educación Física' ? 'selected' : ''}>EBR Primaria Educación Física</option>
                    </optgroup>
                    <optgroup label="EBR - Nivel Secundaria">
                        <option value="EBR - Secundaria - Arte y Cultura" ${currentVal === 'EBR - Secundaria - Arte y Cultura' ? 'selected' : ''}>EBR - Secundaria - Arte y Cultura</option>
                        <option value="EBR - Secundaria - Ciencias Sociales" ${currentVal === 'EBR - Secundaria - Ciencias Sociales' ? 'selected' : ''}>EBR - Secundaria - Ciencias Sociales</option>
                        <option value="EBR - Secundaria - Ciencia y Tecnología" ${currentVal === 'EBR - Secundaria - Ciencia y Tecnología' ? 'selected' : ''}>EBR - Secundaria - Ciencia y Tecnología</option>
                        <option value="EBR - Secundaria - Comunicación" ${currentVal === 'EBR - Secundaria - Comunicación' ? 'selected' : ''}>EBR - Secundaria - Comunicación</option>
                        <option value="EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica" ${currentVal === 'EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica' ? 'selected' : ''}>EBR - Secundaria - Desarrollo Personal, Ciudadanía y Cívica</option>
                        <option value="EBR - Secundaria - Educación Física" ${currentVal === 'EBR - Secundaria - Educación Física' ? 'selected' : ''}>EBR - Secundaria - Educación Física</option>
                        <option value="EBR - Secundaria - Educación Religiosa" ${currentVal === 'EBR - Secundaria - Educación Religiosa' ? 'selected' : ''}>EBR - Secundaria - Educación Religiosa</option>
                        <option value="EBR - Secundaria - Educación para el Trabajo" ${currentVal === 'EBR - Secundaria - Educación para el Trabajo' ? 'selected' : ''}>EBR - Secundaria - Educación para el Trabajo</option>
                        <option value="EBR - Secundaria - Inglés como Lengua Extranjera" ${currentVal === 'EBR - Secundaria - Inglés como Lengua Extranjera' ? 'selected' : ''}>EBR - Secundaria - Inglés como Lengua Extranjera</option>
                        <option value="EBR - Secundaria - Matemática" ${currentVal === 'EBR - Secundaria - Matemática' ? 'selected' : ''}>EBR - Secundaria - Matemática</option>
                        <option value="EBR - Secundaria - Profesor de Innovación Pedagógica" ${currentVal === 'EBR - Secundaria - Profesor de Innovación Pedagógica' ? 'selected' : ''}>EBR - Secundaria - Profesor de Innovación Pedagógica</option>
                    </optgroup>
                `;
            }
            this.handleQuestionTargetChange('ASCENSO');
        } else if (domain === 'medicine') {
            if (targetSelect) {
                targetSelect.innerHTML = `
                    <option value="ENAM">ENAM</option>
                    <option value="SERUMS" selected>SERUMS</option>
                    <option value="RESIDENTADO">RESIDENTADO</option>
                `;
            }
            if (careerSelect) {
                const currentVal = this.currentItem?.career || '';
                careerSelect.innerHTML = `
                    <option value="Medicina Humana" ${currentVal === 'Medicina Humana' ? 'selected' : ''}>Medicina Humana</option>
                    <option value="Enfermería" ${currentVal === 'Enfermería' ? 'selected' : ''}>Enfermería</option>
                `;
            }
            this.handleQuestionTargetChange('SERUMS');
        } else {
            this.handleQuestionTargetChange('N/A');
        }

        const caseSelect = document.getElementById('generic-case-id');
        if (caseSelect) {
            const currentCaseId = caseSelect.value || this.currentItem?.case_id || '';
            const filteredCases = (this.allCases || []).filter(c => !domain || domain === 'all' || c.domain === domain);
            caseSelect.innerHTML = `
                <option value="">-- Pregunta Independiente (Sin caso) --</option>
                ${filteredCases.map(c => `
                    <option value="${this.escapeHtml(c.id)}" ${String(currentCaseId) === String(c.id) ? 'selected' : ''}>
                        [${this.escapeHtml(c.code)}] ${this.escapeHtml(c.title || (c.description_text ? c.description_text.replace(/<[^>]*>/g, '').substring(0, 45) + '...' : c.code))}
                    </option>
                `).join('')}
            `;
        }
    }

    handleQuestionTargetChange(target) {
        const optionDContainer = document.getElementById('opt3-container');
        const optionDInput = document.getElementById('generic-opt3');
        const optionsSelect = document.getElementById('generic-correct-ans');
        const isEducation = ['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(target);

        if (optionDContainer) {
            if (isEducation) {
                optionDContainer.style.display = 'none';
                if (optionDInput) optionDInput.removeAttribute('required');
                if (optionsSelect && optionsSelect.value === '3') optionsSelect.value = '0';
                if (optionsSelect && optionsSelect.options[3]) optionsSelect.options[3].style.display = 'none';
            } else {
                optionDContainer.style.display = 'block';
                if (optionDInput) optionDInput.setAttribute('required', 'required');
                if (optionsSelect && optionsSelect.options[3]) optionsSelect.options[3].style.display = 'block';
            }
        }
    }

    // =========================================================================
    // SELECCIÓN MASIVA Y FILTROS EN CLIENTE
    // =========================================================================

    selectVisibleItems() {
        const activeTab = document.querySelector('.tab-content.active');
        if (!activeTab) return;

        const visibleCheckboxes = Array.from(activeTab.querySelectorAll('.admin-item-checkbox')).filter((cb) => {
            const card = cb.closest('.admin-item-card, .item-card');
            return Boolean(card && card.style.display !== 'none');
        });

        if (visibleCheckboxes.length === 0) return;

        const targetType = this.selectedType || visibleCheckboxes[0].dataset.type || '';
        visibleCheckboxes.forEach((cb) => {
            if (targetType && cb.dataset.type && cb.dataset.type !== targetType) return;
            cb.checked = true;
            const id = cb.dataset.id;
            if (cb.dataset.type) this.selectedType = cb.dataset.type;
            if (!this.selectedIds.includes(id)) {
                this.selectedIds.push(id);
            }
        });

        this.updateBulkActionsBar();
    }

    clearBulkSelection() {
        this.selectedIds = [];
        this.selectedType = '';
        this.lastCheckedCheckbox = null;
        document.querySelectorAll('.admin-item-checkbox').forEach((cb) => { cb.checked = false; });
        const bar = document.getElementById('admin-bulk-actions-bar');
        if (bar) bar.classList.remove('active');
    }

    updateBulkActionsBar() {
        const bar = document.getElementById('admin-bulk-actions-bar');
        const text = document.getElementById('bulk-actions-text');
        if (!bar || !text) return;

        const count = this.selectedIds.length;
        if (count > 0) {
            text.textContent = `${count} elemento${count > 1 ? 's' : ''} seleccionado${count > 1 ? 's' : ''}`;
            bar.classList.add('active');
        } else {
            bar.classList.remove('active');
        }
    }

    async handleBulkDelete() {
        if (this.selectedIds.length === 0) return;

        const type = this.selectedType;
        const count = this.selectedIds.length;

        const activeTab = document.querySelector('.tab-content.active');
        const selectedTitles = [];
        if (activeTab) {
            this.selectedIds.forEach((id) => {
                const cb = activeTab.querySelector(`.admin-item-checkbox[data-id="${id}"]`);
                if (cb) {
                    const card = cb.closest('.admin-item-card, .item-card');
                    if (card) {
                        const titleEl = card.querySelector('h3');
                        const title = card.dataset.name || (titleEl ? titleEl.textContent.trim() : `ID: ${id}`);
                        if (title && !selectedTitles.includes(title)) {
                            selectedTitles.push(title);
                        }
                    }
                }
            });
        }

        const maxDisplay = 8;
        const previewList = selectedTitles.slice(0, maxDisplay).map(t => `• ${t}`).join('\n');
        const remaining = selectedTitles.length - maxDisplay;
        const remainingText = remaining > 0 ? `\n... y ${remaining} elemento(s) más.` : '';

        const typeLabels = {
            bulletin: 'Boletín IA',
            question: 'Preguntas',
            case: 'Casuísticas',
            student: 'Alumnos',
            admin: 'Administradores'
        };
        const typeFriendly = typeLabels[type] || type;

        const confirmMsg = `¿Estás seguro de que deseas eliminar permanentemente estos ${count} elementos de tipo "${typeFriendly}"?\n\nElementos que se eliminarán:\n${previewList}${remainingText}\n\n⚠️ Esta acción no se puede deshacer y eliminará permanentemente todos los recursos e imágenes asociadas.`;

        if (!await window.confirmationModal.show(confirmMsg, 'Eliminación Masiva', 'Eliminar Todo', 'Cancelar')) {
            return;
        }

        const bulkBtn = document.getElementById('bulk-delete-btn');
        const originalHTML = bulkBtn ? bulkBtn.innerHTML : '';
        try {
            if (bulkBtn) {
                bulkBtn.disabled = true;
                bulkBtn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Eliminando...';
            }

            const response = await window.NetworkService.fetch(`${window.AppConfig.API_URL}/api/admin/bulk-delete`, {
                method: 'DELETE',
                body: JSON.stringify({
                    type,
                    ids: this.selectedIds
                })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || 'Error al eliminar elementos en lote');
            }

            const result = await response.json().catch(() => ({ deleted: count }));
            this.clearBulkSelection();

            await window.confirmationModal.showAlert(`Eliminación masiva completada con éxito. Se eliminaron ${result.deleted} elementos.`, 'Éxito');
            await this.refreshEntityByType(type);
        } catch (error) {
            console.error('❌ Error en borrado masivo:', error);
            await window.confirmationModal.showAlert(`Error al eliminar en lote: ${error.message}`, 'Error');
        } finally {
            if (bulkBtn) {
                bulkBtn.disabled = false;
                bulkBtn.innerHTML = originalHTML;
            }
        }
    }

    applySearchFilterForTab(tabId) {
        const state = this.searchState && this.searchState[tabId];
        if (!state) return;

        const tabContent = document.getElementById(tabId);
        if (!tabContent) return;

        const searchInput = tabContent.querySelector('.admin-search-input');
        if (searchInput) searchInput.value = state.search || '';

        const typeSelect = tabContent.querySelector('.admin-type-filter');
        if (typeSelect && state.filter) typeSelect.value = state.filter;

        const roleSelect = tabContent.querySelector('.admin-role-filter');
        if (roleSelect && state.role) roleSelect.value = state.role;

        const tierSelect = tabContent.querySelector('.admin-tier-filter');
        if (tierSelect && state.tier) tierSelect.value = state.tier;

        const sortSelect = tabContent.querySelector('.tab-sort-select');
        if (sortSelect && this.tabSortState && this.tabSortState[tabId]) {
            sortSelect.value = this.tabSortState[tabId];
        }

        const items = tabContent.querySelectorAll('.admin-item-card, .item-card');
        const searchVal = (state.search || '').trim().toLowerCase();

        items.forEach((item) => {
            let matchesText = true;
            if (searchVal) {
                const textContent = (item.textContent || '').toLowerCase();
                const emailAttr = (item.dataset.email || '').toLowerCase();
                const nameAttr = (item.dataset.name || '').toLowerCase();
                matchesText = textContent.includes(searchVal) || emailAttr.includes(searchVal) || nameAttr.includes(searchVal);
            }

            let matchesType = true;
            if (state.filter && state.filter !== 'all') {
                matchesType = item.dataset.resourceType === state.filter;
            }

            let matchesRole = true;
            if (state.role && state.role !== 'all') {
                matchesRole = (item.dataset.role || 'student') === state.role;
            }

            let matchesTier = true;
            if (state.tier && state.tier !== 'all') {
                matchesTier = (item.dataset.tier || '').toLowerCase() === state.tier.toLowerCase();
            }

            item.style.display = (matchesText && matchesType && matchesRole && matchesTier) ? '' : 'none';
        });

        const visibleItems = Array.from(items).filter(item => item.style.display !== 'none');
        let emptyState = tabContent.querySelector('.search-empty-state');

        if (visibleItems.length === 0 && (state.search || (state.filter && state.filter !== 'all') || (state.role && state.role !== 'all') || (state.tier && state.tier !== 'all'))) {
            const emptyMsg = state.search
                ? `🔍 No se encontraron resultados para "${state.search}"`
                : 'No hay elementos que coincidan con los filtros seleccionados.';
            if (!emptyState) {
                emptyState = document.createElement('p');
                emptyState.className = 'search-empty-state empty-state';
                emptyState.textContent = emptyMsg;
                tabContent.appendChild(emptyState);
            } else {
                emptyState.textContent = emptyMsg;
                emptyState.style.display = '';
            }
        } else if (emptyState) {
            emptyState.style.display = 'none';
        }
    }
}

const _isAdminJestEnv = typeof process !== 'undefined' && process.env && Boolean(process.env.JEST_WORKER_ID);

// Inicializar administrador cuando el DOM y los servicios estén listos y verificados
if (typeof document !== 'undefined' && !_isAdminJestEnv) {
    document.addEventListener('DOMContentLoaded', () => {
        const verifyAdminAndInit = async () => {
            try {
                if (!window.NetworkService || !window.sessionManager) {
                    setTimeout(verifyAdminAndInit, 50);
                    return;
                }

                const user = await window.sessionManager.initialize();
                if (!user || user.role !== 'admin') {
                    console.warn('⛔ [Admin Shield] Acceso no autorizado denegado. Redirigiendo...');
                    document.body.innerHTML = '';
                    window.location.replace('/');
                    return;
                }

                // Acceso verificado criptográficamente por el backend: retirar escudo
                const shield = document.getElementById('admin-shield-style');
                if (shield) shield.remove();
                document.documentElement.style.display = '';

                window.adminManager = new AdminManager();
            } catch (err) {
                console.error('❌ [Admin Shield] Error verificando privilegios:', err);
                document.body.innerHTML = '';
                window.location.replace('/');
            }
        };

        verifyAdminAndInit();
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        AdminManager,
        ADMIN_BULLETIN_TYPES,
        createAdminItemCardHTML,
        safeAdminHtml
    };
}
