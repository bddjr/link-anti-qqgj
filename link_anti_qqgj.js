// @ts-check
/// <reference path="./type.d.ts" />

// 核心逻辑：只处理字符串和选项，不读取页面状态。
(() => {
    /** @type {LinkOptions} */
    const defaults = {
        keepProtocol: true, protocolStyle: ':/', dot: '｡',
        ipv4Format: 'dotted', ipv6Colon: '：', description: null
    };
    const defaultDescription = '这是一个防Q群管家撤回的链接\n【复制后在浏览器粘贴访问】';
    const introSeparator = '\n@\n';
    const dots = /[｡．。]/g;
    const colons = /[：︓]/g;

    /** @param {string} value */
    function filterDescription(value) {
        const removed = new Set();
        const text = value.replace(/\r\n?/g, '\n').replace(/[/\\?#／＼？＃﹨﹖﹟︖⁄∕∖⧵⧸⧹]/gu, char => {
            removed.add(char);
            return '';
        });
        return { text, removed: [...removed] };
    }

    /** @returns {{host: string, format: LinkOptions['ipv4Format']} | null} */
    function readIPv4(host) {
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
            const bytes = host.split('.').map(Number);
            return bytes.every(byte => byte <= 255) ? { host: bytes.join('.'), format: 'dotted' } : null;
        }

        // 整数形式统一还原成四段，再记录回填时应选的进制。
        const format = /^0x[\da-f]{1,8}$/i.test(host) ? 'hex'
            : /^0[0-7]{1,11}$/.test(host) ? 'octal'
            : /^(?:0|[1-9]\d{0,9})$/.test(host) ? 'decimal' : null;
        if (!format) return null;
        const n = format === 'octal' ? parseInt(host, 8) : Number(host);
        if (n > 0xffffffff) return null;
        return { host: [24, 16, 8, 0].map(shift => (n >>> shift) & 255).join('.'), format };
    }

    function isIPv6(host) {
        if (host.includes('.')) {
            const end = host.lastIndexOf(':') + 1;
            if (!end || readIPv4(host.slice(end))?.format !== 'dotted') return false;
            host = host.slice(0, end) + '0:0'; // 嵌入的 IPv4 占两段。
        }
        const halves = host.split('::');
        if (halves.length > 2) return false;
        const groups = halves.flatMap(part => part ? part.split(':') : []);
        return (halves.length === 2 ? groups.length < 8 : groups.length === 8)
            && groups.every(group => /^[\da-f]{1,4}$/i.test(group));
    }

    function splitHost(raw) {
        const host = raw.replace(dots, '.').replace(colons, ':');
        if (host.startsWith('[')) {
            const match = /^\[([^\]]+)\](?::(\d+))?$/.exec(host);
            if (!match || !isIPv6(match[1])) return null;
            return { hostname: match[1], port: match[2] || '', bracketed: true };
        }
        if (/[\[\]\s]/.test(host)) return null;
        const last = host.lastIndexOf(':');
        if (last < 0) return { hostname: host, port: '', bracketed: false };
        const before = host.slice(0, last), after = host.slice(last + 1);
        const numeric = /^\d+$/.test(after);
        if (before.includes(':')) {
            // 回填时，变形地址后唯一的英文冒号可明确指示端口。否则优先认作完整 IPv6。
            const explicitPort = numeric && raw.indexOf(':') === last && isIPv6(before);
            if (!explicitPort && isIPv6(host)) return { hostname: host, port: '', bracketed: false };
            if (!explicitPort && !isIPv6(before)) return null;
        }
        if (!before || !numeric) return null;
        return { hostname: before, port: after, bracketed: false };
    }

    // 在第一个分隔符前切开，保留右侧的 /、? 或 #，包括空查询和空片段。
    function splitAt(text, delimiter) {
        const index = text.indexOf(delimiter);
        return index < 0 ? [text, ''] : [text.slice(0, index), text.slice(index)];
    }

    function readScheme(head) {
        const match = /^([a-z][a-z\d+.\u200b-]*)[:：︓]([/\u200b]*)/i.exec(head);
        if (!match) return null;
        const name = match[1].replaceAll('\u200b', '');
        const slashes = match[2].replaceAll('\u200b', '');
        if (!slashes && !/^(?:https?|ftps?|wss?)$/i.test(name)) {
            // 排除 example.com:80、localhost:8080、user:pass@host 和 fe80::1。
            const rest = head.slice(match[0].length).split('/', 1)[0];
            if (name.includes('.') || /^\d+$/.test(rest) || rest.includes('@')
                || (/^[a-f\d]{1,4}$/i.test(name) && /[:：︓]/.test(rest))) return null;
        }
        return { length: match[0].length, protocol: name.toLowerCase() + ':', slashes };
    }

    /** @param {string} value @returns {ParsedAddress} */
    function parseAddress(value) {
        // 最后一行独立的 @ 分隔介绍和网址。无协议时，开头的空格也可能属于介绍。
        const normalized = value.replace(/\r\n?/g, '\n').trimEnd();
        const tag = normalized.lastIndexOf(introSeparator);
        const original = tag < 0 ? normalized.trimStart() : normalized;
        /** @type {ParsedAddress} */
        const result = {
            original, kind: original ? 'text' : 'empty', protocol: '', networkPrefix: '', userinfo: '',
            hostname: '', bracketed: false, port: '', pathname: '', search: '', hash: '', detected: {}
        };
        if (!original) return result;
        const hints = result.detected;
        let text = original;
        if (tag >= 0) {
            const intro = text.slice(0, tag);
            const prefix = /^\s*([a-z][a-z\d+.-]*:\/{0,2})\n@\n/i.exec(intro);
            const filtered = filterDescription(intro.slice(prefix?.[0].length || 0));
            hints.description = filtered.text;
            if (filtered.removed.length) result.removedDescriptionChars = filtered.removed;
            text = (prefix?.[1] || '') + text.slice(tag + introSeparator.length).trimStart();
        }

        // 先分开查询和片段，防止嵌套网址里的分隔符影响外层主机。
        const [beforeHash, hash] = splitAt(text.replace(/[\n\t]/g, ''), '#');
        const [beforeQuery, search] = splitAt(beforeHash, '?');
        const head = beforeQuery.replace(/^\u200b+/, '').replace(/[\\／＼]/g, '/');
        const scheme = readScheme(head);
        const networkPrefix = !scheme && head.startsWith('//') ? '//' : '';
        const [authority, pathname] = splitAt(head.slice(scheme?.length ?? networkPrefix.length), '/');
        const at = authority.lastIndexOf('@');
        const userinfo = authority.slice(0, at + 1);
        const raw = authority.slice(at + 1).replaceAll('\u200b', '');
        const host = splitHost(raw);
        if (!host || (!host.hostname && (scheme || userinfo))) return result;

        const ipv4 = readIPv4(host.hostname);
        const ipv6 = host.hostname.includes(':');
        const hostname = ipv4?.host ?? host.hostname;
        if (!scheme && !networkPrefix && !ipv4 && !ipv6 && !hostname.includes('.') && !host.port
            && !pathname && !search && !hash && !/^localhost$/i.test(hostname)) return result;

        // 普通网址沿用当前设置，只有能辨认出变形的输入才恢复选项。
        const kind = ipv6 ? 'ipv6' : ipv4 ? 'ipv4' : hostname ? 'domain' : 'relative';
        const dot = raw.match(dots)?.[0];
        const colon = ipv6 && raw.match(colons)?.[0];
        const bareLabel = kind === 'domain' && !hostname.includes('.') && scheme?.slashes === '';
        if (dot || colon || bareLabel || (ipv4 && ipv4.format !== 'dotted') || hints.description != null) {
            if (scheme) {
                hints.keepProtocol = true;
                hints.protocolStyle = scheme.slashes ? ':/' : ':';
            }
            if (dot) hints.dot = /** @type {LinkOptions['dot']} */ (dot);
            if (colon) hints.ipv6Colon = colon === '︓' ? '︓' : '：';
            if (ipv4) hints.ipv4Format = ipv4.format;
        }
        return { ...result, ...host, kind, protocol: scheme?.protocol || '', networkPrefix, userinfo,
            hostname, pathname, search, hash };
    }

    /** @param {ParsedAddress} address @param {LinkOptions} options */
    function formatHost(address, options) {
        const { hostname, kind, bracketed } = address;
        if (kind === 'ipv6') {
            const host = hostname.replaceAll(':', options.ipv6Colon === '︓' ? '︓' : '：');
            return bracketed ? `[${host}]` : host;
        }
        if (kind === 'ipv4' && options.ipv4Format !== 'dotted') {
            const ip = hostname.split('.').reduce((value, byte) => value * 256 + Number(byte), 0);
            if (options.ipv4Format === 'hex') return '0x' + ip.toString(16);
            if (options.ipv4Format === 'octal') return '0' + ip.toString(8);
            return String(ip);
        }
        return hostname.replaceAll('.', options.dot);
    }

    /** @param {ParsedAddress} address @param {Partial<LinkOptions>} [overrides] */
    function formatAddress(address, overrides = {}) {
        if (address.kind === 'text' || address.kind === 'empty') return address.original;
        const options = { ...defaults, ...address.detected, ...overrides };
        const prefix = options.keepProtocol && address.protocol
            ? address.protocol + (options.protocolStyle === ':' ? '' : '/') : '';
        const description = options.description ? filterDescription(options.description).text : '';
        const intro = description ? (prefix ? introSeparator : '') + description + introSeparator : '';
        const port = address.port ? ':' + address.port : '';
        const tail = (address.pathname + address.search + address.hash)
            .replaceAll('://', '%3A//')
            .replace(/[.｡．。]/g, dot => dot === '.' ? '%2E' : encodeURIComponent(dot));
        return prefix + intro + address.networkPrefix + address.userinfo + formatHost(address, options) + port + tail;
    }

    // 保留原来的单次转换接口。
    function link_anti_qqgj(input, withDescription = false, description = defaultDescription) {
        return formatAddress(parseAddress(input), { description: withDescription ? description : null });
    }

    const LinkConverter = { defaults, defaultDescription, filterDescription, parseAddress, formatAddress, link_anti_qqgj };
    // 使用普通脚本支持 file:// 直接打开，Node 也可直接导入同一份核心代码。
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { LinkConverter, parseAddress, formatAddress, link_anti_qqgj };
    } else {
        globalThis.LinkConverter = LinkConverter;
    }
})();
