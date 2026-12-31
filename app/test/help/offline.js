'use strict';
// Loaded before the program in the test of the buttons: nothing outside this computer can be reached (no shop, no search
// engine, no AI is ever asked by a test) — every such try fails at once, as it does without internet.
const dns = require('dns');
const LOCAL = /^(localhost|127\.0\.0\.1|::1|0\.0\.0\.0|::)$/;
const refuse = (host) => Object.assign(new Error('getaddrinfo ENOTFOUND ' + host), { code: 'ENOTFOUND', errno: -3008, syscall: 'getaddrinfo', hostname: host });
const real = dns.lookup;
dns.lookup = function (host, o, cb) { if (LOCAL.test(host)) return real.call(dns, host, o, cb); const f = typeof o === 'function' ? o : cb; process.nextTick(() => f(refuse(host))); };
const realP = dns.promises.lookup;
dns.promises.lookup = async (host, o) => { if (LOCAL.test(host)) return realP.call(dns.promises, host, o); throw refuse(host); };
