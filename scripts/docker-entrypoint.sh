#!/bin/sh
set -eu

case ${TG_WS_PROXY_PROXY_PROTOCOL:-false} in
    true|True|1) set -- "$@" --proxy-protocol ;;
    false|False|0) ;;
    *) echo 'Invalid TG_WS_PROXY_PROXY_PROTOCOL' >&2; exit 2 ;;
esac
if [ -n "${TG_WS_PROXY_FAKE_TLS_DOMAIN:-}" ]; then
    set -- "$@" --fake-tls-domain "$TG_WS_PROXY_FAKE_TLS_DOMAIN"
fi
exec /usr/local/bin/TgWsProxyPlus "$@"
