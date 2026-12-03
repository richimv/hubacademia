/**
 * quizReviewRenderer.js
 * Renderizador modular y minimalista de tarjetas de revisión del simulador (/quiz).
 */

const _reviewWin = typeof window !== 'undefined' ? window : {};
_reviewWin.UIComponents = _reviewWin.UIComponents || {};

/** Shared study/review content policy: blank editor markup is not an explanation. */
_reviewWin.UIComponents.getQuestionExplanation = function (question) {
    const raw = typeof question?.explanation === 'string' ? question.explanation.trim() : '';
    const visibleText = raw.replace(/<[^>]*>/g, '')
        .replace(/&(?:nbsp|#160|#x0*a0|#8203|#x200b);/gi, '')
        .replace(/[\s\u200b-\u200d\ufeff]/g, '');
    const hasMedia = /<(?:img|svg|video|audio|iframe|math)\b/i.test(raw);
    const text = visibleText || hasMedia ? raw : '';
    const imageUrl = typeof question?.explanation_image_url === 'string' ? question.explanation_image_url.trim() : '';
    return { text, imageUrl, hasContent: Boolean(text || imageUrl) };
};

_reviewWin.UIComponents.createReviewCardHTML = function (config) {
    if (!config || !config.question) {
        return '<div class="review-card-error">Error: Datos de pregunta no disponibles.</div>';
    }

    const { question, answer, index, isDemo, career } = config;
    const safeResolve = (typeof window !== 'undefined' && window.resolveImageUrl) ? window.resolveImageUrl : (url => url);
    const markdown = typeof window !== 'undefined' ? window.MarkdownRenderer : null;

    let imageHTML = '';
    if (question.image_url) {
        const resolvedImg = safeResolve(question.image_url);
        imageHTML = `
        <div class="review-q-image-container">
            <img src="${resolvedImg}" loading="lazy" alt="Pregunta ${index + 1}">
        </div>`;
    }

    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    let optionsHTML = '';
    const optionsList = question.options || [];
    optionsList.forEach((optText, optIdx) => {
        let className = 'review-opt';
        const letter = letters[optIdx] || (optIdx + 1);
        let badgeHTML = '';

        if (optIdx === question.correct_option_index) {
            className += ' r-correct';
            badgeHTML = `<span class="review-opt-status-badge correct" title="Opción Correcta"><i class="fas fa-check-circle"></i><span class="badge-text"> Correcta</span></span>`;
        } else if (answer && optIdx === answer.userAnswer) {
            className += ' r-wrong';
            badgeHTML = `<span class="review-opt-status-badge wrong" title="Tu respuesta"><i class="fas fa-times-circle"></i><span class="badge-text"> Tu respuesta</span></span>`;
        }

        optionsHTML += `
        <div class="${className}">
            <span class="review-opt-letter">${letter}</span>
            <span class="review-opt-text">${optText}</span>
            ${badgeHTML}
        </div>`;
    });

    const rawQuestionText = question.question_text || 'Pregunta sin texto disponible.';
    const questionTextHTML = markdown ? markdown.render(rawQuestionText) : rawQuestionText;

    const explanation = _reviewWin.UIComponents.getQuestionExplanation(question);
    const rawExpText = explanation.text;
    const expTextHTML = markdown ? markdown.render(rawExpText) : rawExpText.replace(/\n/g, '<br>');

    let expImageHTML = '';
    if (explanation.imageUrl) {
        const resolvedExpImg = safeResolve(explanation.imageUrl);
        expImageHTML = `
        <div class="review-explanation-image-container">
            <img src="${resolvedExpImg}" loading="lazy" alt="Sustento gráfico">
        </div>`;
    }

    let caseScenarioHTML = '';
    const hasCaseContent = Boolean(
        (question.case_description && String(question.case_description).trim()) ||
        (question.case_image_url && typeof question.case_image_url === 'string' && question.case_image_url.trim())
    );

    const searchStr = (typeof window !== 'undefined' && window.location && window.location.search) ? window.location.search : '';
    const isEducation = (searchStr.includes('context=EDUCACION') || (career && !career.includes('Medicina') && !career.includes('Enfermería')));
    const caseLabel = isEducation ? 'Casuística Anidada' : 'Viñeta Clínica Compartida';
    const caseOrderNum = question.case_order || (index + 1);

    if (hasCaseContent) {
        const rawCaseDesc = question.case_description || '';
        const caseDescHTML = markdown ? markdown.render(rawCaseDesc) : rawCaseDesc;

        let caseImgHTML = '';
        if (question.case_image_url) {
            caseImgHTML = `
            <div class="review-case-image-wrap">
                <img src="${safeResolve(question.case_image_url)}" loading="lazy" alt="Material del caso">
            </div>`;
        }

        caseScenarioHTML = `
        <div class="review-case-box">
            <div class="review-case-badge-row">
                <span class="review-case-pill">
                    <i class="fas fa-layer-group"></i> ${caseLabel}
                </span>
                <span class="review-case-order-pill">Pregunta ${caseOrderNum}</span>
            </div>
            ${rawCaseDesc.trim() ? `<div class="review-case-body">${caseDescHTML}</div>` : ''}
            ${caseImgHTML}
        </div>`;
    } else if (question.case_id) {
        caseScenarioHTML = `
        <div class="review-case-minimal-pill-row">
            <span class="review-case-pill">
                <i class="fas fa-link"></i> ${caseLabel} • Pregunta ${caseOrderNum}
            </span>
        </div>`;
    }

    return `
    <div class="review-card ${question.image_url ? 'has-image' : ''}" data-qindex="${index}">
        ${caseScenarioHTML}
        <div class="review-card-header">
            <span class="review-q-badge">Pregunta ${index + 1}</span>
            <div class="review-q-text">
                ${questionTextHTML}
            </div>
        </div>
        ${imageHTML}
        <div class="review-options">
            ${optionsHTML}
        </div>
        ${explanation.hasContent ? `<div class="review-explanation">
            <div class="review-explanation-header">
                <span class="review-exp-tag">
                    <i class="fas fa-lightbulb"></i> Explicación y Sustento
                </span>
            </div>
            ${explanation.text ? `<div class="review-explanation-body">${expTextHTML}</div>` : ''}
            ${expImageHTML}
        </div>` : ''}
            ${!isDemo && !searchStr.includes('demo=true') ? `
            <div class="review-tutor-action-row">
                <button type="button" class="btn-review-tutor-trigger" onclick="window.openTutorForReviewQuestion(${index})">
                    <img src="/assets/hubifrente.png" alt="Hubi" class="btn-review-tutor-icon">
                    <span>Consultar Tutor IA</span>
                </button>
            </div>` : ''}
    </div>`;
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        getQuestionExplanation: _reviewWin.UIComponents.getQuestionExplanation,
        createReviewCardHTML: _reviewWin.UIComponents.createReviewCardHTML
    };
}
