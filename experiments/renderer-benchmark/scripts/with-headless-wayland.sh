#!/usr/bin/env bash
set -euo pipefail

REUSE_EXISTING=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --reuse-existing)
      REUSE_EXISTING=1
      shift
      ;;
    --)
      shift
      break
      ;;
    -h|--help)
      cat <<'EOF'
Usage: with-headless-wayland.sh [--reuse-existing] <command> [args...]

Starts a pure-Wayland headless Mutter compositor (1920x1200@60 on wayland-0,
no X11) using the user D-Bus session, exports WAYLAND_DISPLAY=wayland-0 and
XDG_SESSION_TYPE=wayland, unsets DISPLAY, runs <command>, and cleans up
gnome-shell and the Wayland socket on exit.
EOF
      exit 0
      ;;
    *)
      break
      ;;
  esac
done

if [[ $# -eq 0 ]]; then
  echo "with-headless-wayland.sh: missing command to execute" >&2
  exit 2
fi

UID_NUM="$(id -u)"
RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/${UID_NUM}}"
WAYLAND_NAME="wayland-0"
WAYLAND_SOCK="${RUNTIME_DIR}/${WAYLAND_NAME}"
DBUS_SOCK="${RUNTIME_DIR}/bus"

if [[ ! -S "${DBUS_SOCK}" ]]; then
  echo "with-headless-wayland.sh: user D-Bus socket not found at ${DBUS_SOCK}" >&2
  exit 1
fi

export XDG_RUNTIME_DIR="${RUNTIME_DIR}"
export DBUS_SESSION_BUS_ADDRESS="unix:path=${DBUS_SOCK}"

SHELL_PID=""
SPAWNED=0
LOG_FILE=""

cleanup() {
  local rc=$?
  if [[ "${SPAWNED}" -eq 1 ]]; then
    if [[ -n "${SHELL_PID}" ]] && kill -0 "${SHELL_PID}" 2>/dev/null; then
      kill -TERM "${SHELL_PID}" 2>/dev/null || true
      for _ in $(seq 1 30); do
        if ! kill -0 "${SHELL_PID}" 2>/dev/null; then
          break
        fi
        sleep 0.1
      done
      if kill -0 "${SHELL_PID}" 2>/dev/null; then
        kill -KILL "${SHELL_PID}" 2>/dev/null || true
      fi
      wait "${SHELL_PID}" 2>/dev/null || true
    fi
    rm -f "${WAYLAND_SOCK}" "${WAYLAND_SOCK}.lock"
  fi
  if [[ -n "${LOG_FILE}" && -f "${LOG_FILE}" ]]; then
    rm -f "${LOG_FILE}"
  fi
  exit "${rc}"
}
trap cleanup EXIT INT TERM

if [[ -S "${WAYLAND_SOCK}" ]]; then
  if [[ "${REUSE_EXISTING}" -eq 1 ]]; then
    echo "with-headless-wayland.sh: reusing existing Wayland socket ${WAYLAND_SOCK}" >&2
  else
    echo "with-headless-wayland.sh: ${WAYLAND_SOCK} already exists (pass --reuse-existing to attach to an active session)" >&2
    exit 1
  fi
else
  # Remove stale non-socket/lock remnants if any
  rm -f "${WAYLAND_SOCK}" "${WAYLAND_SOCK}.lock"
  LOG_FILE="$(mktemp)"
  env -u DISPLAY \
    XDG_RUNTIME_DIR="${RUNTIME_DIR}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS}" \
    gnome-shell --headless --virtual-monitor 1920x1200@60 --wayland-display "${WAYLAND_NAME}" --no-x11 \
    >"${LOG_FILE}" 2>&1 &
  SHELL_PID=$!
  SPAWNED=1

  READY=0
  for _ in $(seq 1 150); do
    if ! kill -0 "${SHELL_PID}" 2>/dev/null; then
      echo "with-headless-wayland.sh: gnome-shell exited prematurely:" >&2
      tail -n 40 "${LOG_FILE}" >&2 || true
      exit 1
    fi
    if [[ -S "${WAYLAND_SOCK}" ]]; then
      READY=1
      break
    fi
    sleep 0.1
  done

  if [[ "${READY}" -ne 1 ]]; then
    echo "with-headless-wayland.sh: timed out waiting for ${WAYLAND_SOCK}:" >&2
    tail -n 40 "${LOG_FILE}" >&2 || true
    exit 1
  fi

  # Brief settle so Mutter virtual-monitor Meta-0 registers with DisplayConfig (gdctl)
  for _ in $(seq 1 30); do
    if WAYLAND_DISPLAY="${WAYLAND_NAME}" XDG_SESSION_TYPE="wayland" gdctl show >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
fi

unset DISPLAY || true
export WAYLAND_DISPLAY="${WAYLAND_NAME}"
export XDG_SESSION_TYPE="wayland"

"$@"
