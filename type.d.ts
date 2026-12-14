export interface LinkOptions {
    keepProtocol: boolean;
    protocolStyle: ':' | ':/';
    dot: '｡' | '．' | '。';
    ipv4Format: 'dotted' | 'decimal' | 'hex' | 'octal';
    ipv6Colon: '：' | '︓';
    description: string | null;
}

export interface ParsedAddress {
    kind: 'empty' | 'text' | 'relative' | 'domain' | 'ipv4' | 'ipv6';
    original: string;
    protocol: string;
    networkPrefix: string;
    userinfo: string;
    hostname: string;
    bracketed: boolean;
    port: string;
    pathname: string;
    search: string;
    hash: string;
    removedDescriptionChars?: string[];
    detected: Partial<LinkOptions>;
}
