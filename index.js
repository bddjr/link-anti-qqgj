// @ts-check
/// <reference path="./type.d.ts" />

// 界面逻辑：管理输入、选项和预览，转换规则统一由核心脚本提供。
(() => {
    const { parseAddress, formatAddress, defaultDescription, filterDescription } = globalThis.LinkConverter;
    const byId = id => document.getElementById(id);
    const input = /** @type {HTMLTextAreaElement} */ (byId('inputlink'));
    const output = /** @type {HTMLTextAreaElement} */ (byId('outputlink'));
    const description = /** @type {HTMLTextAreaElement} */ (byId('inputdescription'));
    const form = /** @type {HTMLFormElement} */ (byId('options'));
    const styles = /** @type {HTMLFieldSetElement} */ (byId('protocolStyles'));
    const keepProtocol = /** @type {HTMLInputElement} */ (form.elements.namedItem('keepProtocol'));
    const withDescription = /** @type {HTMLInputElement} */ (byId('checkbox_need_description'));
    const choices = ['protocolStyle', 'dot', 'ipv4Format', 'ipv6Colon'].map(name => ({
        name, control: /** @type {RadioNodeList | HTMLSelectElement} */ (form.elements.namedItem(name))
    }));
    const copy = /** @type {HTMLButtonElement} */ (byId('btnCopy'));
    const refill = /** @type {HTMLButtonElement} */ (byId('btnRefill'));
    const fields = byId('fields');
    const toggle = byId('toggleFields');
    const showCopyStatus = notice('copyStatus', 3000);
    const showDescriptionHint = notice('descriptionHint', 3500);
    const ruleExamples = Array.from(document.querySelectorAll('.rule-example'), row => ({
        address: parseAddress(row.querySelector('code').textContent),
        result: row.querySelector('samp')
    }));
    const kinds = {
        empty: '等待输入', text: '未识别为网址，保留原文', relative: '相对地址',
        domain: '域名', ipv4: 'IPv4', ipv6: 'IPv6'
    };
    /** @type {ParsedAddress} */
    let address;

    function notice(id, duration) {
        const element = byId(id);
        const initial = element.textContent;
        let timer;
        return function show(message = '') {
            clearTimeout(timer);
            element.textContent = message || initial;
            element.classList.toggle('notice', !!message);
            if (message) timer = setTimeout(show, duration);
        };
    }

    /** @param {string[]} [removed] */
    function showRemoved(removed = []) {
        showDescriptionHint(removed.length ? `已从介绍中移除：${removed.join('、')}` : '');
    }

    function cleanDescriptionInput() {
        const { value, selectionStart, selectionEnd, selectionDirection } = description;
        const { text, removed } = filterDescription(value);
        if (!removed.length) return;
        // 清理后让光标留在原编辑位置。
        const offset = position => filterDescription(value.slice(0, position)).text.length;
        description.value = text;
        description.setSelectionRange(offset(selectionStart), offset(selectionEnd), selectionDirection);
        showRemoved(removed);
    }

    function restoreOptions() {
        const { detected, removedDescriptionChars } = address;
        for (const { name, control } of choices) {
            if (detected[name] != null) control.value = detected[name];
        }
        if (detected.keepProtocol != null) keepProtocol.checked = detected.keepProtocol;
        if (detected.description != null) {
            withDescription.checked = true;
            description.value = detected.description;
            showRemoved(removedDescriptionChars);
        }
    }

    function render(updateExamples = true) {
        styles.disabled = !keepProtocol.checked;
        description.hidden = description.disabled = !withDescription.checked;
        const options = { keepProtocol: keepProtocol.checked };
        for (const { name, control } of choices) options[name] = control.value;
        if (updateExamples) {
            for (const example of ruleExamples) {
                example.result.textContent = formatAddress(example.address, options);
            }
        }
        output.value = formatAddress(address, { ...options, description: description.disabled ? null : description.value });
        copy.disabled = refill.disabled = !output.value;
        showCopyStatus();
    }

    // 只改路径时保留手动选择的样式，回填当前输出时也不重置选项。
    function readInput(replacing = true) {
        const previous = address;
        address = parseAddress(input.value);
        const { original, hostname, detected, kind, port } = address;
        const restore = original !== output.value && (replacing || previous?.hostname !== hostname
            || Object.entries(detected).some(([key, value]) => previous.detected[key] !== value));
        if (restore) restoreOptions();
        byId('parseStatus').textContent = kinds[kind] + (port ? ` · 端口 ${port}` : '');
        for (const field of fields.querySelectorAll('dd')) {
            field.textContent = address[field.dataset.field] || '—';
        }
        render(!previous || restore);
    }

    input.addEventListener('input', event => {
        const { inputType, data } = /** @type {InputEvent} */ (event);
        readInput(!inputType || inputType === 'insertFromPaste' || data === input.value);
    });
    function onOptionChange(event) {
        const editingDescription = event.target === description;
        if (editingDescription && !event.isComposing) cleanDescriptionInput();
        render(!editingDescription);
    }
    form.addEventListener('input', onOptionChange);
    description.addEventListener('compositionend', onOptionChange);
    form.addEventListener('submit', event => event.preventDefault());
    byId('resetOptions').addEventListener('click', () => {
        form.reset();
        showRemoved();
        render();
    });
    document.querySelectorAll('button[data-example]').forEach(button => {
        button.addEventListener('click', () => {
            input.value = button.getAttribute('data-example');
            readInput();
        });
    });
    refill.addEventListener('click', () => {
        input.value = output.value;
        readInput();
        input.focus();
    });
    toggle.addEventListener('click', () => {
        fields.hidden = !fields.hidden;
        toggle.setAttribute('aria-expanded', String(!fields.hidden));
        toggle.textContent = fields.hidden ? '解析详情' : '收起详情';
    });
    copy.addEventListener('click', async () => {
        const text = output.value;
        try {
            await navigator.clipboard.writeText(text);
            if (text === output.value) showCopyStatus('已复制');
        } catch {
            if (text !== output.value) return;
            output.focus();
            output.select();
            showCopyStatus('已选中，请手动复制');
        }
    });
    description.defaultValue = defaultDescription;
    readInput();
})();
