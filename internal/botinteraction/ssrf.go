package botinteraction

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"time"
)

var ErrSSRFBlocked = errors.New("webhook target points to a blocked internal or private network address")

type webhookAllowlist struct {
	hosts []string
	cidrs []netip.Prefix
}

func parseWebhookAllowlist(raw string) webhookAllowlist {
	var out webhookAllowlist
	for _, entry := range strings.Split(raw, ",") {
		item := strings.ToLower(strings.TrimSpace(entry))
		if item == "" {
			continue
		}
		if p, err := netip.ParsePrefix(item); err == nil {
			out.cidrs = append(out.cidrs, p)
			continue
		}
		if addr, err := netip.ParseAddr(item); err == nil {
			out.cidrs = append(out.cidrs, netip.PrefixFrom(addr, addr.BitLen()))
			continue
		}
		out.hosts = append(out.hosts, item)
	}
	return out
}

func (a webhookAllowlist) allowsHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if addr, err := netip.ParseAddr(h); err == nil {
		return a.allowsAddr(addr)
	}
	for _, pattern := range a.hosts {
		if pattern == h {
			return true
		}
		if strings.HasPrefix(pattern, "*.") && strings.HasSuffix(h, pattern[1:]) && len(h) > len(pattern[1:]) {
			return true
		}
	}
	return false
}

func (a webhookAllowlist) allowsAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	for _, c := range a.cidrs {
		if c.Contains(addr) {
			return true
		}
	}
	return false
}

func isBlockedIP(ip net.IP, allow webhookAllowlist, host string) bool {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	if allow.allowsAddr(addr) || allow.allowsHost(host) {
		return false
	}
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() || addr.IsInterfaceLocalMulticast() {
		return true
	}
	// Block CGNAT 100.64.0.0/10.
	cgnat := netip.MustParsePrefix("100.64.0.0/10")
	return cgnat.Contains(addr)
}

func envWebhookAllowlist() string {
	return os.Getenv("AGENTFLOW_WEBHOOK_ALLOWED_HOSTS")
}

func newSSRFProtectedClient(timeout time.Duration, allowedEnv string) *http.Client {
	allow := parseWebhookAllowlist(allowedEnv)
	dialer := &net.Dialer{Timeout: 8 * time.Second, KeepAlive: 30 * time.Second}
	transport := &http.Transport{
		Proxy: nil,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			for _, ipAddr := range ips {
				if isBlockedIP(ipAddr.IP, allow, host) {
					return nil, ErrSSRFBlocked
				}
			}
			var lastErr error
			for _, ipAddr := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("no addresses resolved for %s", host)
			}
			return nil, lastErr
		},
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// ValidateGenericWebhookURL checks scheme, format, and allowlist rules on save/send.
func ValidateGenericWebhookURL(raw, allowedEnv string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) == 0 || len(trimmed) > 512 {
		return "", errors.New("webhook URL must be 1 to 512 characters")
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" {
		return "", errors.New("invalid webhook URL")
	}
	allow := parseWebhookAllowlist(allowedEnv)
	host := u.Hostname()
	switch strings.ToLower(u.Scheme) {
	case "https":
	case "http":
		if !allow.allowsHost(host) {
			return "", errors.New("webhook URL must use https:// (or be listed in AGENTFLOW_WEBHOOK_ALLOWED_HOSTS)")
		}
	default:
		return "", errors.New("webhook URL must use https://")
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		if isBlockedIP(addr.AsSlice(), allow, host) {
			return "", ErrSSRFBlocked
		}
	}
	return u.String(), nil
}
