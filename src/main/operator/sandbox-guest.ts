// What runs INSIDE the Operator's computer (the private WSL 2 guest): the script that sets a fresh
// Ubuntu up with a Docker of its own, the small program that starts that Docker and passes calls
// to it, and the firewall rules around its containers. Adapted from the upstream engine's
// desktop/runtime (Dockerfile.windows, windows-guest.py, guest-config.mjs; Apache-2.0).
// Strings only: nothing here runs on Windows.

/** The base system, Docker and the build plugin: fetched by Ensemble, each checked against its SHA-256. */
export const GUEST_DOWNLOADS = {
  rootfs: {
    name: 'ubuntu-base-24.04.5-base-amd64.tar.gz',
    url: 'https://cdimage.ubuntu.com/ubuntu-base/releases/24.04.5/release/ubuntu-base-24.04.5-base-amd64.tar.gz',
    bytes: 30_028_293,
    sha256: 'e77b6f10c2590cef872b33ee9f635a0e3fd1f57fb074c0e52b5c7f56147a0c86',
  },
  docker: {
    name: 'docker-28.5.1.tgz',
    url: 'https://download.docker.com/linux/static/stable/x86_64/docker-28.5.1.tgz',
    bytes: 82_150_845,
    sha256: '5c0d19f31fece1accd0358bb8cff591fe25d7b6cba19f0fd412cbfdc07f75ff6',
  },
  buildx: {
    name: 'buildx-v0.39.1.linux-amd64',
    url: 'https://github.com/docker/buildx/releases/download/v0.39.1/buildx-v0.39.1.linux-amd64',
    bytes: 68_296_864,
    sha256: '903090816da68f8bc1a2ff5346dd163a5adacfce4548d003c75df42cd47a9bf4',
  },
} as const

export const GUEST_PATHS = {
  program: '/usr/local/lib/ensemble-operator/guest.py',
  /** What the docker bridge on Windows calls (native/operator-docker.cs). */
  docker: '/usr/local/bin/operator-docker',
  identity: '/var/lib/ensemble-operator/identity',
}

/**
 * Starts the guest's Docker and passes docker calls to it. `start` reads {"identity": "<12 hex>"}
 * on its input and refuses a guest that was set up for another identity. `docker ...` makes the
 * folder of a workspace call first, then becomes the real docker.
 */
export const GUEST_PROGRAM = `import json
import os
import re
import subprocess
import sys
import time

docker = '/usr/local/bin/docker'

if sys.argv[1] == 'docker':
    args = sys.argv[2:]
    if args and args[0] == 'exec' and '--workdir' in args:
        index = args.index('--workdir')
        directory = args[index + 1]
        container = args[index + 2]
        if re.fullmatch(r'/workspace/[a-zA-Z0-9_-]{1,100}', directory) and re.fullmatch(r'nod-workspace-[a-f0-9]{12}', container):
            subprocess.run([docker, 'exec', '--user', 'node', '--workdir', '/workspace', container, 'mkdir', '-p', '--', directory], check=True, stdout=subprocess.DEVNULL)
    os.execv(docker, [docker, *args])

if sys.argv[1] != 'start':
    sys.exit(64)
config = json.loads(sys.stdin.buffer.read(8193))
if not re.fullmatch(r'[a-f0-9]{12}', config['identity']):
    sys.exit(64)
identity = '${GUEST_PATHS.identity}'
os.makedirs(os.path.dirname(identity), mode=0o700, exist_ok=True)
if os.path.exists(identity):
    if open(identity).read() != config['identity']:
        sys.exit('This computer was set up for another Operator.')
else:
    with open(identity, 'x') as file:
        file.write(config['identity'])
def ready():
    try:
        return subprocess.run([docker, 'info'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20).returncode == 0
    except subprocess.TimeoutExpired:
        return False
if not ready():
    with open('/var/log/operator-docker.log', 'ab') as log:
        subprocess.Popen(['/usr/local/bin/dockerd', '--config-file=/etc/docker/daemon.json', '--host=unix:///var/run/docker.sock'], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
deadline = time.monotonic() + 300
while time.monotonic() < deadline:
    if ready():
        sys.exit(0)
    time.sleep(0.5)
with open('/var/log/operator-docker.log', 'rb') as log:
    log.seek(max(0, log.seek(0, os.SEEK_END) - 4096))
    lines = [line for line in log.read().decode(errors='replace').split('\\n') if line.strip()]
sys.exit('Docker did not start: ' + (lines[-1][-200:] if lines else 'no log'))
`

/**
 * Sets the fresh system up. Expects /tmp/docker.tgz, /tmp/docker-buildx and /tmp/guest.py to be
 * there already (Ensemble downloads and checks them on Windows and hands them in). Afterwards the
 * guest sees nothing of Windows: no drives mounted, no Windows programs started from inside.
 */
export const GUEST_PROVISION = `#!/bin/bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -o Acquire::Retries=3
apt-get install -o Acquire::Retries=3 -y --no-install-recommends python3 iptables iproute2 ca-certificates procps libseccomp2
rm -rf /var/lib/apt/lists/*
tar -xzf /tmp/docker.tgz --strip-components=1 -C /usr/local/bin
mkdir -p /etc/docker /usr/local/lib/docker/cli-plugins /usr/local/lib/ensemble-operator /var/lib/ensemble-operator
install -m 555 /tmp/docker-buildx /usr/local/lib/docker/cli-plugins/docker-buildx
install -m 555 /tmp/guest.py ${GUEST_PATHS.program}
rm -f /tmp/docker.tgz /tmp/docker-buildx /tmp/guest.py
printf '%s\\n' '{"bridge":"none","dns":["1.1.1.1","8.8.8.8"],"storage-driver":"overlay2","userland-proxy":true,"iptables":true,"ip6tables":false,"ipv6":false,"log-driver":"local","log-opts":{"max-size":"10m","max-file":"2"}}' > /etc/docker/daemon.json
printf '%s\\n' '#!/bin/sh' 'exec /usr/bin/python3 ${GUEST_PATHS.program} docker "$@"' > ${GUEST_PATHS.docker}
chmod 555 ${GUEST_PATHS.docker}
printf '%s\\n' '[automount]' 'enabled=false' 'mountFsTab=false' '[interop]' 'enabled=false' 'appendWindowsPath=false' '[user]' 'default=root' > /etc/wsl.conf
/usr/local/bin/docker --version
`

/**
 * The containers may reach the internet and nothing else: not this PC, not the home network, not
 * each other. (Upstream's protectNetworks, without the database network Ensemble does not use.)
 */
export const GUEST_FIREWALL = `#!/bin/bash
set -euo pipefail
# Docker makes this chain when it starts and never empties it. Made here first, the rules are in place before any container runs.
iptables -w 10 -N DOCKER-USER 2>/dev/null || true
{
printf '%s\\n' '*filter' ':OPERATOR-WORKLOADS - [0:0]' '-F OPERATOR-WORKLOADS'
for range in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3; do
  printf '%s\\n' "-A OPERATOR-WORKLOADS -d $range -j REJECT"
done
printf '%s\\n' '-A OPERATOR-WORKLOADS -j RETURN' 'COMMIT'
} | iptables-restore --wait 10 --noflush
for interface in nod-workspace nod-browser; do
  iptables -w 10 -C DOCKER-USER -i "$interface" -j OPERATOR-WORKLOADS 2>/dev/null || iptables -w 10 -I DOCKER-USER 1 -i "$interface" -j OPERATOR-WORKLOADS
  iptables -w 10 -C INPUT -i "$interface" -j DROP 2>/dev/null || iptables -w 10 -I INPUT 1 -i "$interface" -j DROP
done
`

/** What the two images are built from, inside vendor/operator (the engine's own .dockerignore list, less what Ensemble removed). */
export const IMAGE_CONTEXT = ['Dockerfile.workspace', 'Dockerfile.browser', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'patches', 'src']

/** How each container is run: the engine's own settings (upstream finishRuntime), unchanged. */
export function containerArgs(role: 'workspace' | 'browser', identity: string): { args: string[]; command: string[] } {
  if (role === 'workspace')
    return {
      args: [
        '--restart', 'unless-stopped',
        '--network', `nod-workspace-${identity}`,
        '--init',
        '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges:true',
        '--pids-limit', '1024',
        '--memory', '2g',
        '--cpus', '2',
        '--volume', `nod-workspace-${identity}:/workspace`,
        '--volume', `nod-tools-${identity}:/home/node`,
        '--entrypoint', '/usr/bin/sleep',
      ],
      command: ['infinity'],
    }
  return {
    args: [
      '--restart', 'unless-stopped',
      '--network', `nod-browser-${identity}`,
      '--init',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges:true',
      '--read-only',
      '--pids-limit', '768',
      '--memory', '2g',
      '--cpus', '2',
      '--shm-size', '256m',
      '--tmpfs', '/tmp:size=1g',
      '--tmpfs', '/home/node:uid=1000,gid=1000,mode=700,size=256m',
      '--volume', `nod-browser-${identity}:/data`,
    ],
    command: [],
  }
}

/** Asks the browser container whether its control socket answers (upstream's readiness probe). */
export const BROWSER_PROBE =
  'const s=require("node:net").connect("/data/control.sock");s.on("connect",()=>{s.end();process.exit(0)});s.on("error",(e)=>{console.error("The browser did not answer: "+e.message);process.exit(1)})'
