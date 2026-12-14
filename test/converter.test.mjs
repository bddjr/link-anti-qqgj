import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAddress as parse, formatAddress, link_anti_qqgj } from '../link_anti_qqgj.js';

const protocolStyles = /** @type {const} */ ([':', ':/']);

/**
 * @param {string} value
 * @param {Parameters<typeof formatAddress>[1]} [options]
 */
const convert = (value, options) => formatAddress(parse(value), options);

/**
 * @param {string} value
 * @param {Parameters<typeof formatAddress>[1]} [options]
 */
function roundTrip(value, options = {}) {
    const result = convert(value, options);
    const first = parse(value), pasted = parse(result);
    assert.equal(convert(result), result, `not stable: ${value} → ${result}`);
    for (const field of /** @type {const} */ (['hostname', 'port', 'bracketed', 'userinfo', 'networkPrefix'])) {
        assert.equal(pasted[field], first[field], `${field} changed: ${value} → ${result}`);
    }
    assert.equal(decodeURIComponent(pasted.hash), decodeURIComponent(first.hash));
    assert.equal(pasted.protocol, options.keepProtocol === false ? '' : first.protocol);
    return result;
}

test('recognizes slash variants, defaults to :/ and never adds a scheme or trailing slash', () => {
    for (const scheme of ['https://', 'https:/', 'https:', 'https:\\', 'HTTPS:／／', 'https：／']) {
        assert.equal(roundTrip(scheme + 'example.com'), 'https:/example｡com');
    }
    assert.equal(roundTrip('http://example.com'), 'http:/example｡com');
    assert.equal(roundTrip('http:\\example.com\\abc'), 'http:/example｡com/abc');
    assert.equal(roundTrip('h\u200bttps:\u200b／\u200b／example.com/p'), 'https:/example｡com/p');
    assert.equal(roundTrip('example.com'), 'example｡com');
    assert.equal(roundTrip('//example.com/'), '//example｡com/');
    assert.equal(roundTrip('https://localhost:80', { protocolStyle: ':' }), 'https:localhost:80');
    assert.equal(roundTrip('https://example.com:443/?#', { keepProtocol: false }), 'example｡com:443/?#');
    assert.equal(link_anti_qqgj('https://example.com'), 'https:/example｡com');
});

test('old double-slash results normalize to the available single-slash style', () => {
    assert.equal(parse('https://example｡com').detected.protocolStyle, ':/');
    assert.equal(roundTrip('https://example｡com:443/a'), 'https:/example｡com:443/a');
    assert.equal(roundTrip('https://[：：1]:8080/'), 'https:/[：：1]:8080/');
});

test('restores protocol and dot selections and strips invisible separators from old results', () => {
    for (const protocolStyle of protocolStyles) {
        for (const dot of /** @type {const} */ (['｡', '．', '。'])) {
            const options = { protocolStyle, dot };
            const formatted = roundTrip('https://a.中国:0080/a?x=1#top', options);
            assert.equal(formatted, `https${protocolStyle}a${dot}中国:0080/a?x=1#top`);
            assert.deepEqual(parse(formatted).detected, { ...options, keepProtocol: true });
            assert.equal(roundTrip(`https${protocolStyle}a\u200b${dot}\u200b中\u200b国:0080/a?x=1#top`), formatted);
        }
    }
});

test('parses all six fields independently, keeping default ports, query bytes and fragments', () => {
    const url = 'https:／／user:p@exam\u200bple．com:00443／a%2Fb?x=1:2&b=\\x?c#k?u=a.com';
    const parsed = parse(url);
    assert.deepEqual([parsed.protocol, parsed.hostname, parsed.port, parsed.pathname, parsed.search, parsed.hash],
        ['https:', 'example.com', '00443', '/a%2Fb', '?x=1:2&b=\\x?c', '#k?u=a.com']);
    assert.equal(roundTrip(url, { dot: '｡' }),
        'https:/user:p@example｡com:00443/a%2Fb?x=1:2&b=\\x?c#k?u=a%2Ecom');
    for (const host of ['example.com', 'localhost', '127.0.0.1']) {
        assert.equal(parse(`${host}:8080/path`).port, '8080');
    }
    assert.equal(roundTrip('example.com:8080'), 'example｡com:8080');
    assert.equal(roundTrip('127.0.0.1:8080'), '127｡0｡0｡1:8080');
});

test('distinguishes IPv6 colons from explicit ports, including compressed ends', () => {
    for (const ipv6Colon of /** @type {const} */ (['：', '︓'])) {
        for (const host of ['::', '::1', '1::', '[::]', 'fe80::1', '2001:db8::8080', '::ffff:192.0.2.1']) {
            assert.equal(roundTrip(host, { ipv6Colon }), host.replaceAll(':', ipv6Colon));
            assert.equal(parse(host).port, '');
        }
        for (const protocolStyle of protocolStyles) {
            const formatted = roundTrip('https://[2001:db8::1]:8080/a?x=::#::', { protocolStyle, ipv6Colon });
            assert.equal(formatted, `https${protocolStyle}[${'2001:db8::1'.replaceAll(':', ipv6Colon)}]:8080/a?x=::#::`);
        }
    }
    assert.equal(roundTrip('1:::8080'), '1：：:8080');
    assert.equal(roundTrip('::1:65535'), '：：1:65535');
    assert.equal(roundTrip('2001:db8:0:0:0:0:0:1:443'), '2001：db8：0：0：0：0：0：1:443');
    assert.equal(parse('2001︓db8︓︓1:8080').port, '8080');
    assert.equal(parse('2001:db8::1:8080').port, ''); // Ambiguous; prefer the valid address.
    assert.equal(roundTrip('[：：1]：80'), '[：：1]:80');
});

test('IPv4 integer representations round-trip without sign extension or port changes', () => {
    const expected = { decimal: '2130706433', hex: '0x7f000001', octal: '017700000001' };
    for (const ipv4Format of /** @type {(keyof typeof expected)[]} */ (Object.keys(expected))) {
        const host = expected[ipv4Format];
        const url = roundTrip('http://127.0.0.1:80/p', { ipv4Format });
        assert.equal(url, `http:/${host}:80/p`);
        assert.equal(convert(url, { ipv4Format: 'dotted' }), 'http:/127｡0｡0｡1:80/p');
        for (const addr of ['0.0.0.0', '0.0.0.1', '128.0.0.0', '255.255.255.255']) {
            roundTrip(`${addr}:0`, { ipv4Format });
        }
    }
    assert.notEqual(parse('256.0.0.1').kind, 'ipv4');
    assert.notEqual(parse('4294967296').kind, 'ipv4');
});

test('plain words remain text while dotted international names retain their spelling', () => {
    for (const label of ['中国', 'XN--FIQS8S', 'xn--fiqs8s', 'РФ', 'com']) {
        assert.equal(parse(label).kind, 'text');
        assert.equal(parse('example.' + label).kind, 'domain');
        assert.equal(roundTrip('example.' + label), 'example｡' + label);
    }
});

test('converts every host dot', () => {
    for (const host of ['www.example', 'www.example.com', 'www.google.com', 'example.fly', 'example.flyf']) {
        assert.equal(roundTrip(host), host.replaceAll('.', '｡'));
    }
});

test('complex URL keeps outer and nested ports and all six component boundaries on paste', () => {
    const input = 'https://www.example.com:443/example.com?mirror=https://cdn.example.net:8080/v1.2/guide.pdf'
        + '&next=https://example.中国:9443/a.b&file=report%20v2.pdf#/preview/https://img.example.org:9000/map.png?from=web.example';
    const result = roundTrip(input);
    assert.equal(result, 'https:/www｡example｡com:443/example%2Ecom?mirror=https%3A//cdn%2Eexample%2Enet:8080/v1%2E2/guide%2Epdf'
        + '&next=https%3A//example%2E中国:9443/a%2Eb&file=report%20v2%2Epdf#/preview/https%3A//img%2Eexample%2Eorg:9000/map%2Epng?from=web%2Eexample');
    const original = parse(input), pasted = parse(result);
    for (const field of /** @type {const} */ (['pathname', 'search', 'hash'])) {
        assert.equal(decodeURIComponent(pasted[field]), decodeURIComponent(original[field]));
    }
});

test('encodes dots and nested :// in paths, queries and fragments without changing ports or escapes', () => {
    for (const [input, expected] of [
        ['/www.example/web.example', '/www%2Eexample/web%2Eexample'],
        ['/www.example.com/www.google.com', '/www%2Eexample%2Ecom/www%2Egoogle%2Ecom'],
        ['/example.fly/example.flyf?a=x.FLY&b=y.fly-more', '/example%2Efly/example%2Eflyf?a=x%2EFLY&b=y%2Efly-more'],
        ['/a..b/./../end.', '/a%2E%2Eb/%2E/%2E%2E/end%2E'],
        ['/a｡b．c。d', '/a%EF%BD%A1b%EF%BC%8Ec%E3%80%82d'],
        ['/redirect?url=example.中国', '/redirect?url=example%2E中国'],
        ['/example.xn--fiqs8s', '/example%2Exn--fiqs8s'],
        ['example.com/path/a.b.cn/info.html?url=https://example.中国/a%20b&v=1.2#example.com',
            'example｡com/path/a%2Eb%2Ecn/info%2Ehtml?url=https%3A//example%2E中国/a%20b&v=1%2E2#example%2Ecom'],
        ['/go/http://abc.net/p?x=example.XN--FIQS8S&u=a.рф', '/go/http%3A//abc%2Enet/p?x=example%2EXN--FIQS8S&u=a%2Eрф'],
        ['?u=http://abc.net:8080/a//b', '?u=http%3A//abc%2Enet:8080/a//b'],
        ['https://a.com:80/go/https://b.net:443/http://c.cn?q=a:/b&u=x%3A//y#https://d.com',
            'https:/a｡com:80/go/https%3A//b%2Enet:443/http%3A//c%2Ecn?q=a:/b&u=x%3A//y#https%3A//d%2Ecom'],
        ['#https%3A//a%2Ecom:80/p#http://192.0.2.1:8080', '#https%3A//a%2Ecom:80/p#http%3A//192%2E0%2E2%2E1:8080'],
        ['example.com?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1', 'example｡com?url=https%3A%2F%2Fexample%2Ecom%2Fa%3Fb%3D1'],
        ['/x%2Ey.com%2F?q=a%2eb%2Ecom&x=%25%zz', '/x%2Ey%2Ecom%2F?q=a%2eb%2Ecom&x=%25%zz'],
        ['/dir/app.js?file=a.notlisted&value=%2E', '/dir/app%2Ejs?file=a%2Enotlisted&value=%2E']
    ]) {
        assert.equal(roundTrip(input), expected);
        assert.equal(link_anti_qqgj(input), expected);
    }
});

test('the default introduction has two editable lines, without indentation or an extra notice', () => {
    const description = '这是一个防Q群管家撤回的链接\n【复制后在浏览器粘贴访问】';
    const input = 'https://example.com';
    assert.equal(link_anti_qqgj(input, true), `https:/\n@\n${description}\n@\nexample｡com`);
    assert.equal(link_anti_qqgj(input, true, '一\r\n二'), 'https:/\n@\n一\n二\n@\nexample｡com');
    assert.equal(link_anti_qqgj(input, true, ''), 'https:/example｡com');
});

test('custom introductions retain blank lines and user whitespace on repeated paste', () => {
    for (const input of ['http://example.com:80/a', 'example.com/p', '//example.com']) {
        for (const description of ['演示链接', '第一行\n\n第二行', '  保留前导空格\n\t末行  ', '\n留白\n', '联系 a@b.com\n@\n末行']) {
            const result = roundTrip(input, { description });
            assert.equal(parse(result).detected.description, description);
            assert.equal(parse(result.replaceAll('\n', '\r\n')).detected.description, description);
        }
    }
});

test('filters URL boundaries only in introductions, including pasted and legacy input', () => {
    const forbidden = '/\\?#／＼？＃﹨﹖﹟︖⁄∕∖⧵⧸⧹';
    const description = `  甲${forbidden}乙\n\n  联系 a@b.com：好！`;
    const clean = '  甲乙\n\n  联系 a@b.com：好！';
    const input = 'https://example.com:8080/a/b?x=1#part';
    const tail = 'example｡com:8080/a/b?x=1#part';
    const expected = `https:/\n@\n${clean}\n@\n${tail}`;
    assert.equal(roundTrip(input, { description }), expected);
    assert.equal(link_anti_qqgj(input, true, description), expected);
    assert.equal(roundTrip(input, { description: forbidden }), `https:/${tail}`);
    assert.equal(roundTrip(input, { description, keepProtocol: false }), `${clean}\n@\n${tail}`);
    const pasted = parse(`https:/\n@\n${description}\n@\n${tail}`);
    assert.equal(pasted.detected.description, clean);
    assert.deepEqual(pasted.removedDescriptionChars, Array.from(forbidden));
    assert.equal(formatAddress(pasted), expected);
});

test('incomplete URLs and ordinary text remain editable, not exceptions', () => {
    for (const text of ['', '普通搜索词', 'not a url', 'http://', '[::1', '[::]:', 'example.com:not-a-port']) {
        assert.equal(convert(text), text);
    }
});
