describe('MarkdownRenderer URL safety', () => {
    beforeEach(() => {
        jest.resetModules();
        
        // Mock DOM for sanitization tests in pure Node environment
        class MockNode {
            constructor(tagName = 'DIV') {
                this.tagName = tagName.toUpperCase();
                this._attributesMap = new Map();
                this.childNodes = [];
                this.parentNode = null;
                this.className = '';
                this.style = {};
            }

            get attributes() {
                const arr = [];
                this._attributesMap.forEach((val, name) => {
                    arr.push({ name, value: val });
                });
                return arr;
            }

            setAttribute(name, val) {
                this._attributesMap.set(name.toLowerCase(), String(val));
            }

            getAttribute(name) {
                return this._attributesMap.get(name.toLowerCase()) || null;
            }

            removeAttribute(name) {
                this._attributesMap.delete(name.toLowerCase());
            }

            remove() {
                if (this.parentNode) {
                    this.parentNode.removeChild(this);
                }
            }

            appendChild(node) {
                node.parentNode = this;
                this.childNodes.push(node);
            }

            removeChild(node) {
                const index = this.childNodes.indexOf(node);
                if (index > -1) {
                    this.childNodes.splice(index, 1);
                    node.parentNode = null;
                }
            }

            insertBefore(newNode, referenceNode) {
                const index = this.childNodes.indexOf(referenceNode);
                if (index > -1) {
                    newNode.parentNode = this;
                    this.childNodes.splice(index, 0, newNode);
                } else {
                    this.appendChild(newNode);
                }
            }

            get textContent() {
                return this.childNodes.map(n => n.textContent || '').join('');
            }

            set innerHTML(html) {
                this.childNodes = [];
                // Basic HTML tag parser
                const tagRegex = /<([a-zA-Z0-9]+)([^>]*)>(.*?)<\/\1>|<([a-zA-Z0-9]+)([^>]*)\/?>/g;
                let match;
                let lastIndex = 0;
                while ((match = tagRegex.exec(html)) !== null) {
                    const textBefore = html.substring(lastIndex, match.index);
                    if (textBefore) {
                        const txt = new MockNode('#text');
                        txt.nodeValue = textBefore;
                        this.appendChild(txt);
                    }

                    const tagName = match[1] || match[4];
                    const attrsStr = match[2] || match[5];
                    const content = match[3];

                    const node = new MockNode(tagName);
                    if (attrsStr) {
                        const attrRegex = /([a-zA-Z0-9:-]+)="([^"]*)"/g;
                        let attrMatch;
                        while ((attrMatch = attrRegex.exec(attrsStr)) !== null) {
                            node.setAttribute(attrMatch[1], attrMatch[2]);
                        }
                    }
                    if (content) {
                        node.innerHTML = content;
                    }
                    this.appendChild(node);
                    lastIndex = tagRegex.lastIndex;
                }
                const remainingText = html.substring(lastIndex);
                if (remainingText) {
                    const txt = new MockNode('#text');
                    txt.nodeValue = remainingText;
                    this.appendChild(txt);
                }
            }

            get innerHTML() {
                if (this.tagName === '#TEXT') {
                    return this.nodeValue || '';
                }
                return this.childNodes.map(node => {
                    if (node.tagName === '#TEXT') {
                        return node.nodeValue || '';
                    }
                    const attrs = node.attributes
                        .map(attr => `${attr.name}="${attr.value}"`)
                        .join(' ');
                    const attrsStr = attrs ? ' ' + attrs : '';
                    const selfClosing = ['img', 'br', 'hr', 'input'].includes(node.tagName.toLowerCase());
                    if (selfClosing) {
                        return `<${node.tagName.toLowerCase()}${attrsStr}>`;
                    }
                    return `<${node.tagName.toLowerCase()}${attrsStr}>${node.innerHTML}</${node.tagName.toLowerCase()}>`;
                }).join('');
            }

            querySelectorAll(selector) {
                const tags = selector.split(',').map(s => s.trim().toLowerCase());
                const results = [];
                const traverse = (node) => {
                    if (node.tagName !== '#TEXT') {
                        if (tags.includes('*') || tags.includes(node.tagName.toLowerCase())) {
                            results.push(node);
                        }
                    }
                    node.childNodes.forEach(traverse);
                };
                this.childNodes.forEach(traverse);
                return results;
            }
        }

        global.document = {
            createElement: (tag) => new MockNode(tag)
        };

        global.window = {
            location: {
                origin: 'https://www.hubacademia.com'
            }
        };
        require('../../src/presentation/public/js/utils/markdown-renderer');
    });

    afterEach(() => {
        delete global.window;
        delete global.document;
    });

    it('allows expected safe URL formats', () => {
        const { _isSafeUrl } = window.MarkdownRenderer;

        expect(_isSafeUrl('/assets/logo.png')).toBe(true);
        expect(_isSafeUrl('assets/logo.png')).toBe(true);
        expect(_isSafeUrl('https://www.hubacademia.com/resource')).toBe(true);
        expect(_isSafeUrl('mailto:soporte@hubacademia.com')).toBe(true);
        expect(_isSafeUrl('tel:+511234567')).toBe(true);
        expect(_isSafeUrl('data:image/png;base64,AAAA')).toBe(true);
    });

    it('blocks active or unexpected URL protocols', () => {
        const { _isSafeUrl } = window.MarkdownRenderer;

        expect(_isSafeUrl('javascript:alert(1)')).toBe(false);
        expect(_isSafeUrl('java\nscript:alert(1)')).toBe(false);
        expect(_isSafeUrl('vbscript:msgbox(1)')).toBe(false);
        expect(_isSafeUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
        expect(_isSafeUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+')).toBe(false);
        expect(_isSafeUrl('ftp://example.com/file')).toBe(false);
    });

    it('sanitizes unsafe elements but preserves safe video iframes', () => {
        // Unsafe elements should be removed
        const unsafeInput = '<script>alert(1)</script><p>Hello</p><iframe src="https://attacker.com/malicious"></iframe>';
        const unsafeRendered = window.MarkdownRenderer.render(unsafeInput);
        expect(unsafeRendered).not.toContain('<script>');
        expect(unsafeRendered).not.toContain('attacker.com');
        expect(unsafeRendered).toContain('<p>Hello</p>');

        // Safe YouTube iframe should be preserved
        const youtubeInput = '<p>Video:</p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="560" height="315"></iframe>';
        const youtubeRendered = window.MarkdownRenderer.render(youtubeInput);
        expect(youtubeRendered).toContain('<p>Video:</p>');
        expect(youtubeRendered).toContain('https://www.youtube.com/embed/dQw4w9WgXcQ');

        // Safe Vimeo iframe should be preserved
        const vimeoInput = '<iframe src="https://player.vimeo.com/video/12345"></iframe>';
        const vimeoRendered = window.MarkdownRenderer.render(vimeoInput);
        expect(vimeoRendered).toContain('https://player.vimeo.com/video/12345');
    });

    it('correctly renders markdown tables even when mixed with HTML tags', () => {
        const input = '<p>Some text</p><p>| Header 1 | Header 2 |<br>|---|---|<br>| Cell 1 | Cell 2 |</p>';
        const rendered = window.MarkdownRenderer.render(input);
        expect(rendered).toContain('class="premium-table"');
        expect(rendered).toContain('<th>Header 1</th>');
        expect(rendered).toContain('<td>Cell 1</td>');
        expect(rendered).toContain('class="table-wrapper"');
    });

    it('renders the user comparison table correctly', () => {
        const input = `<p>En el tercer ciclo de primaria, los estudiantes de cuarto grado están trabajando en un proyecto sobre la historia local. Durante una sesión, el docente presenta a los estudiantes un cuadro comparativo con información sobre dos periodos históricos distintos de su comunidad, incluyendo fechas clave, personajes importantes y eventos significativos.</p><p>El docente tiene como propósito que los estudiantes comprendan la noción de secuencia temporal y la utilicen para organizar la información histórica.</p><p>| Periodo Histórico | Fechas Clave | Personajes Importantes | Eventos Significativos |<br>|---|---|---|---|<br>| Fundación de la Ciudad | 1535 - 1550 | Francisco Pizarro, Diego de Almagro | Establecimiento del Cabildo, Reparto de encomiendas |<br>| Independencia Regional | 1821 - 1824 | Simón Bolívar, José de San Martín | Batalla de Junín, Batalla de Ayacucho |</p><p>Considerando el propósito del docente y la información presentada, ¿cuál de las siguientes acciones pedagógicas es más pertinente para que los estudiantes ejerciten el uso de categorías temporales y desarrollen la competencia relacionada con la comprensión de la historia?</p>`;
        const rendered = window.MarkdownRenderer.render(input);
        console.log("RENDERED OUTPUT:", rendered);
        expect(rendered).toContain('class="premium-table"');
        expect(rendered).toContain('<th>Periodo Histórico</th>');
    });

    it('parses inline markdown inside cells and preserves <br> within cells', () => {
        const input = '<p>| **Header 1** | *Header 2* |<br>|---|---|<br>| Cell 1 <br> Line 2 | `code-cell` |</p>';
        const rendered = window.MarkdownRenderer.render(input);
        expect(rendered).toContain('<strong>Header 1</strong>');
        expect(rendered).toContain('<em>Header 2</em>');
        expect(rendered).toContain('<td>Cell 1 <br> Line 2</td>');
        expect(rendered).toContain('<code>code-cell</code>');
    });

    it('extracts clean response from markdown code fence with JSON and unescapes newlines', () => {
        const rawJsonBlock = '```json\n{\n  "intencion": "tutor_academico",\n  "respuesta": "1. Primer concepto clave\\n2. Segundo concepto clave",\n  "sugerencias": ["Profundizar"]\n}\n```';
        const clean = window.MarkdownRenderer._extractCleanResponse(rawJsonBlock);
        expect(clean).toBe('1. Primer concepto clave\n2. Segundo concepto clave');

        const rendered = window.MarkdownRenderer.render(rawJsonBlock);
        expect(rendered).toContain('<ol>');
        expect(rendered).toContain('<li>Primer concepto clave</li>');
        expect(rendered).toContain('<li>Segundo concepto clave</li>');
        expect(rendered).not.toContain('intencion');
        expect(rendered).not.toContain('```json');
    });

    it('correctly renders bullet lists and numbered lists', () => {
        const listMarkdown = '1. Primer paso\n2. Segundo paso\n3. Tercer paso';
        const rendered = window.MarkdownRenderer.render(listMarkdown);
        expect(rendered).toContain('<ol>');
        expect(rendered).toContain('<li>Primer paso</li>');
        expect(rendered).toContain('<li>Segundo paso</li>');
        expect(rendered).toContain('<li>Tercer paso</li>');

        const bulletMarkdown = '- Elemento A\n- Elemento B';
        const renderedBullet = window.MarkdownRenderer.render(bulletMarkdown);
        expect(renderedBullet).toContain('<ul>');
        expect(renderedBullet).toContain('<li>Elemento A</li>');
        expect(renderedBullet).toContain('<li>Elemento B</li>');

        const unicodeBulletMarkdown = '• Punto uno\n• Punto dos\n· Punto tres';
        const renderedUnicode = window.MarkdownRenderer.render(unicodeBulletMarkdown);
        expect(renderedUnicode).toContain('<ul>');
        expect(renderedUnicode).toContain('<li>Punto uno</li>');
        expect(renderedUnicode).toContain('<li>Punto dos</li>');
        expect(renderedUnicode).toContain('<li>Punto tres</li>');
    });

    it('renders punctuation-adjacent bold asterisks (**\'do\'**, **\'-s\'**, **doesn\'t**, **El Verbo Auxiliar \'Do\'**:) with zero stray **', () => {
        const userNote = [
            '¡Excelente pregunta! Es fundamental entender por qué usamos **doesn\'t** en lugar de "not plays".',
            '',
            'La clave está en la estructura del **Present Simple** en inglés para oraciones negativas e interrogativas.',
            '',
            '1. **El Verbo Auxiliar \'Do\'**: En inglés, para formar oraciones negativas e interrogativas en **Present Simple**, necesitamos un verbo auxiliar. Este auxiliar es **\'do\'** (o su forma **\'does\'** para la tercera persona del singular: he, she, it).',
            '',
            '2. **La Regla de la \'-s\'**: El **Present Simple** tiene una regla especial: para la tercera persona del singular (he, she, it), el verbo principal en oraciones afirmativas se le añade una **\'-s\'**.'
        ].join('\n');

        // Simular marked.js estricto con CommonMark (que NO convierte **'do'** ni **'-s'** por puntuación adyacente)
        window.marked = {
            setOptions: jest.fn(),
            parse: jest.fn((md) => `<p>${md}</p>`)
        };

        const rendered = window.MarkdownRenderer.render(userNote);
        expect(rendered).toContain("<strong>doesn't</strong>");
        expect(rendered).toContain('<strong>Present Simple</strong>');
        expect(rendered).toContain("<strong>El Verbo Auxiliar 'Do'</strong>:");
        expect(rendered).toContain("<strong>'do'</strong>");
        expect(rendered).toContain("<strong>'does'</strong>");
        expect(rendered).toContain("<strong>La Regla de la '-s'</strong>:");
        expect(rendered).toContain("<strong>'-s'</strong>.");
        expect(rendered).not.toContain('**');

        // Nota que inicia directamente con **...** no debe disparar isHtml=true y saltarse marked.parse
        const startsWithBold = '**Present Simple**: Tiempo verbal de rutinas.';
        const renderedStart = window.MarkdownRenderer.render(startsWithBold);
        expect(window.marked.parse).toHaveBeenCalledWith('<strong>Present Simple</strong>: Tiempo verbal de rutinas.');
        expect(renderedStart).toContain('<strong>Present Simple</strong>: Tiempo verbal de rutinas.');
    });

    it('preserves literal ** inside inline code, fenced code blocks, LaTeX math, and spaced operators', () => {
        window.katex = {
            renderToString: jest.fn((expr) => `<span class="katex">${expr}</span>`)
        };

        const input = [
            'Usa **usa `npm test` aquí** y ***"clave"*** en el texto.',
            'Código inline: `**literal_inline**` y operador 2 ** 3 = 8.',
            'Fórmula: $x^{**} + a ** b$.',
            '```js',
            'const label = "**\'do\'**";',
            '```'
        ].join('\n');

        const rendered = window.MarkdownRenderer.render(input);
        expect(rendered).toContain('<strong>usa <code>npm test</code> aquí</strong>');
        expect(rendered).toContain('<strong><em>"clave"</em></strong>');
        expect(rendered).toContain('<code>**literal_inline**</code>');
        expect(rendered).toContain('2 ** 3 = 8');
        expect(rendered).toContain('data-latex="x%5E%7B**%7D%20%2B%20a%20**%20b"');
        expect(rendered).toContain('const label = "**\'do\'**";');
    });
});


