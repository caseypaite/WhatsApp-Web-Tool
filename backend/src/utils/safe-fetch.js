// SSRF protection for fetching user-supplied URLs.
//
// Checking a URL once before downloading it is not enough: the download follows
// redirects, and it resolves DNS again (so the answer can change in between).
// The agent below is therefore applied to the download itself. It runs for every
// redirect hop, and it validates the same DNS answer that the socket connects to.
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');

const blockList = (type, subnets) => {
  const list = new net.BlockList();
  subnets.forEach(([address, prefix]) => list.addSubnet(address, prefix, type));
  return list;
};

const NON_PUBLIC_IPV4 = blockList('ipv4', [
  ['0.0.0.0', 8],       // "this" network
  ['10.0.0.0', 8],      // private
  ['100.64.0.0', 10],   // carrier-grade NAT / overlay networks
  ['127.0.0.0', 8],     // loopback
  ['169.254.0.0', 16],  // link-local, including cloud metadata
  ['172.16.0.0', 12],   // private
  ['192.0.0.0', 24],    // IETF protocol assignments
  ['192.0.2.0', 24],    // documentation
  ['192.88.99.0', 24],  // 6to4 relay
  ['192.168.0.0', 16],  // private
  ['198.18.0.0', 15],   // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24],  // documentation
  ['224.0.0.0', 4],     // multicast
  ['240.0.0.0', 4]      // reserved and broadcast
]);

// IPv6 is allow-listed: only global unicast passes. That rejects loopback, unique
// local (fc00::/7), link-local, multicast, IPv4-mapped and NAT64 addresses.
const GLOBAL_UNICAST_IPV6 = blockList('ipv6', [['2000::', 3]]);

// Special-purpose ranges inside global unicast.
const NON_PUBLIC_IPV6 = blockList('ipv6', [
  ['2001::', 23],     // IETF assignments, including Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16],     // 6to4, which embeds an IPv4 address
  ['3fff::', 20]      // documentation
]);

const isPublicAddress = (address) => {
  const family = net.isIP(address);
  if (family === 4) return !NON_PUBLIC_IPV4.check(address, 'ipv4');
  if (family === 6) {
    // Zone IDs (fe80::1%eth0) only occur on non-public addresses.
    if (address.includes('%')) return false;
    return GLOBAL_UNICAST_IPV6.check(address, 'ipv6') && !NON_PUBLIC_IPV6.check(address, 'ipv6');
  }
  return false;
};

const blockedError = () => new Error('Security Error: Potential SSRF attempt blocked.');

const stripBrackets = (hostname) => hostname.replace(/^\[|\]$/g, '');

// `resolve` and `isAllowed` are injectable so tests can run without real DNS.
const createUrlGuard = ({ resolve = dns.lookup, isAllowed = isPublicAddress } = {}) => {
  // Drop-in replacement for dns.lookup that fails if ANY answer is not allowed.
  const lookup = (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);
      if (!addresses.length || !addresses.every(({ address }) => isAllowed(address))) {
        return callback(blockedError());
      }
      if (options.all) return callback(null, addresses);
      return callback(null, addresses[0].address, addresses[0].family);
    });
  };

  // node-fetch calls this for the initial request and again for each redirect.
  const agent = (parsedUrl) => {
    const { protocol } = parsedUrl;
    if (protocol !== 'http:' && protocol !== 'https:') throw blockedError();

    // Sockets skip DNS lookup for IP literals, so check those here.
    const host = stripBrackets(parsedUrl.hostname);
    if (net.isIP(host) && !isAllowed(host)) throw blockedError();

    const Agent = protocol === 'https:' ? https.Agent : http.Agent;
    return new Agent({ lookup });
  };

  // Early check, so callers can reject a bad URL before starting a download.
  const isUrlSafe = (urlString) => new Promise((done) => {
    try {
      const url = new URL(urlString);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return done(false);

      const host = stripBrackets(url.hostname);
      if (net.isIP(host)) return done(isAllowed(host));

      return lookup(host, { all: true }, (err) => done(!err));
    } catch (err) {
      return done(false);
    }
  });

  return { agent, lookup, isUrlSafe };
};

const { agent, isUrlSafe } = createUrlGuard();

module.exports = { agent, isUrlSafe, isPublicAddress, createUrlGuard };
