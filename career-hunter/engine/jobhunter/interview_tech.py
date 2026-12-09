# CHANGE LOG
# 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: Extract role technologies, cross-reference the candidate's submitted résumé packet, and build deep technical primers, cheat-sheets, drill questions, and official reference links for interview training.
"""Technology extraction, submitted-résumé bridging, and technical reference guides for interview preparation."""
from __future__ import annotations
import json
import re
from pathlib import Path
from . import config

CATALOG = [
    {
        'key': 'cpp',
        'pattern': r'\bc\s*/\s*c\+\+|\bc\+\+\b',
        'name': 'C & Modern C++ (C++17/20) Systems Programming',
        'default_priority': 'core',
        'primer': (
            'Air Force Aircrew Training Devices (ATDs) run physics, aerodynamics, sensor, and avionics host models in '
            'compiled C and C++ for deterministic microsecond execution without garbage-collection pauses. Focus on '
            'RAII resource lifetimes, stack vs pre-allocated arena memory, smart pointers (std::unique_ptr), fixed-width '
            'integers (uint16_t/uint32_t) for hardware word packing, endianness, and avoiding dynamic heap allocation '
            'or blocking locks inside cyclic real-time frame loops.'
        ),
        'keyConcepts': [
            'RAII & deterministic destructors vs Java/JVM garbage collection pauses in a 60 Hz frame loop',
            'Stack allocation, pre-allocated ring buffers, and std::array over runtime new/malloc during active simulation frames',
            'Bitwise masking, shifts, and struct alignment/packing (#pragma pack / alignas) for 16-bit and 32-bit avionics words',
            'const correctness, std::span / string_view zero-copy views, and virtual dispatch vs templates',
        ],
        'references': [
            {'title': 'cppreference — C++17 / C++20 Language & Standard Library Reference', 'url': 'https://en.cppreference.com/w/cpp'},
            {'title': 'ISO C++ Core Guidelines (Bjarne Stroustrup & Herb Sutter)', 'url': 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines'},
            {'title': 'LearnCpp — Modern C++ Memory, RAII & Bit Manipulation', 'url': 'https://www.learncpp.com/'},
        ],
        'drillQuestion': 'How do you prevent latency spikes and memory leaks in a long-running C++ flight simulator host process?',
        'talkingPoints': [
            'Pre-allocate buffers and object pools during simulator initialization rather than calling new/malloc inside the 60 Hz / 120 Hz cyclic frame.',
            'Use RAII and std::unique_ptr for clear single ownership, and fixed-width types (uint16_t, int32_t) at hardware ICD boundaries.',
            'Bridge honestly from 11+ years of strongly typed OOP/concurrency in Java & Python while noting focused C++ systems ramp-up.',
        ],
    },
    {
        'key': 'realtime',
        'pattern': r'\breal[- ]time\b|\bflight simulators?\b|\baircrew training devices?\b',
        'name': 'Real-Time Software & Aircrew Training Devices (ATDs)',
        'default_priority': 'core',
        'primer': (
            'High-fidelity C-130J and CV-22 simulators use a deterministic cyclic executive (frame scheduler) typically '
            'running minor frames at 60 Hz (16.67 ms budget) or 120 Hz (8.33 ms budget) synchronized across the Host '
            'computer, Instructor Operator Station (IOS), control loading, motion cueing, and Image Generator (IG). '
            'Missing a frame deadline causes visual/motion transport delay (simulator sickness) or stale avionics bus words.'
        ),
        'keyConcepts': [
            'Hard vs firm real-time: deterministic worst-case execution time (WCET) and jitter bounds matter more than average throughput',
            'Major/minor frame scheduling (e.g., 60 Hz flight dynamics, 20 Hz navigation, 10 Hz environmental updates)',
            'Priority inversion (solved via priority inheritance mutexes or lock-free single-producer/single-consumer queues)',
            'Simulator freeze / reset / sleigh / snapshot states and deterministic replay for aircrew training scenarios',
        ],
        'references': [
            {'title': 'Linux Foundation Real-Time Linux (PREEMPT_RT) Wiki & Scheduling Guide', 'url': 'https://wiki.linuxfoundation.org/realtime/start'},
            {'title': 'man7 — sched(7) Linux Real-Time Policies (SCHED_FIFO, SCHED_RR, SCHED_DEADLINE)', 'url': 'https://man7.org/linux/man-pages/man7/sched.7.html'},
        ],
        'drillQuestion': 'Walk through how you would diagnose a periodic frame overrun in a 60 Hz flight simulator loop.',
        'talkingPoints': [
            'Measure per-subsystem frame timing histograms (min/p99/max) rather than averages to isolate which model or I/O call spikes past 16.67 ms.',
            'Check for blocking syscalls (disk logging, synchronous sockets, mutex contention, or page faults without mlockall) on the real-time thread.',
            'Move non-critical telemetry/logging off the cyclic thread via a lock-free ring buffer to a lower-priority worker core.',
        ],
    },
    {
        'key': 'linux_rhel',
        'pattern': r'\blinux system administration\b|\bred hat enterprise linux\b|\brhel\b',
        'name': 'Linux System Administration & Red Hat Enterprise Linux (RHEL)',
        'default_priority': 'core',
        'primer': (
            'DoD simulator hosts predominantly run STIG-hardened Red Hat Enterprise Linux (RHEL 8/9). Sustainment and '
            'integration require managing systemd services, kernel modules/drivers for PCIe avionics cards, CPU core '
            'isolation and real-time thread priorities, SELinux mandatory access policies, local RPM/DNF repositories '
            'in air-gapped enclaves, and DISA STIG security compliance.'
        ),
        'keyConcepts': [
            'CPU affinity & real-time tuning: isolcpus, taskset, chrt -f (SCHED_FIFO), mlockall, and irqbalance isolation',
            'SELinux troubleshooting in enforcing mode: getenforce, ausearch -m avc, audit2why, semanage fcontext, restorecon',
            'systemd unit hardening, journalctl filtering, udev rules for deterministic /dev hardware device permissions',
            'Air-gapped RHEL patching with local DNF/YUM mirrors, RPM GPG verification, and DISA STIG checklists',
        ],
        'references': [
            {'title': 'Red Hat Enterprise Linux 9 Documentation Portal', 'url': 'https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9'},
            {'title': 'RHEL 9 Optimizing Systems for Real-Time & Low Latency', 'url': 'https://docs.redhat.com/en/documentation/red_hat_enterprise_linux_for_real_time/9'},
        ],
        'drillQuestion': 'A simulator daemon works as root in permissive mode but fails to open a PCIe device node under STIG-hardened RHEL. How do you fix it cleanly?',
        'talkingPoints': [
            'Never disable SELinux; inspect AVC denials with ausearch -m avc -ts recent and journalctl -u <service>.',
            'Write a persistent udev rule assigning the device node to a dedicated service group and apply proper SELinux file context via semanage/restorecon.',
            'Verify systemd unit capabilities, SupplementaryGroups, and DeviceAllow directives so the daemon runs least-privilege.',
        ],
    },
    {
        'key': 'avionics_bus',
        'pattern': r'\bmil[- ]std[- ]?1553\b|\barinc[- ]?429\b',
        'name': 'Avionics Data Buses: MIL-STD-1553B & ARINC-429',
        'default_priority': 'core',
        'primer': (
            'C-130J and CV-22 cockpits communicate over deterministic military/commercial avionics buses simulated or '
            'stimulated via PCIe interface cards. MIL-STD-1553B is a dual-redundant, transformer-coupled, 1 Mbps '
            'command/response time-division multiplexed serial bus (1 Bus Controller [BC], up to 31 Remote Terminals [RT], '
            'and Bus Monitors [BM]) using 20-bit words (3-bit sync, 16-bit payload, 1 odd parity bit). ARINC-429 is a '
            'unidirectional point-to-point twisted-pair bus (12.5 kbps low speed or 100 kbps high speed) carrying 32-bit '
            'words identified by an 8-bit octal label.'
        ),
        'keyConcepts': [
            'MIL-STD-1553B word types: Command (5-bit RT addr, T/R bit, 5-bit subaddress/mode, 5-bit word count), Data (16-bit), Status (5-bit RT addr + status flags)',
            '1553B deterministic bus schedule: BC initiates every transfer (BC->RT, RT->BC, RT->RT, Mode Codes); dual Bus A / Bus B failover',
            'ARINC-429 32-bit word layout: Bits 1-8 Octal Label (transmitted MSB first!), 9-10 SDI, 11-29 Data (BNR or BCD), 30-31 SSM, 32 Odd Parity',
            'ICD (Interface Control Document) scaling: engineering units (knots, degrees) <-> fixed-point scaled two\'s complement / BNR bits',
        ],
        'references': [
            {'title': 'AIM Online — MIL-STD-1553 Tutorial & Protocol Reference', 'url': 'https://www.aim-online.com/products-overview/tutorials/mil-std-1553-tutorial/'},
            {'title': 'AIM Online — ARINC-429 Specification & Word Format Tutorial', 'url': 'https://www.aim-online.com/products-overview/tutorials/arinc429-tutorial/'},
        ],
        'drillQuestion': 'Compare MIL-STD-1553B and ARINC-429 topology and explain how an Interface Control Document (ICD) maps a flight parameter onto bus words.',
        'talkingPoints': [
            '1553B is bidirectional command/response at 1 Mbps managed centrally by a Bus Controller across up to 31 RTs; ARINC-429 is unidirectional broadcast (1 transmitter, up to 20 receivers) at 12.5/100 kbps.',
            'In both protocols, software packs/unpacks engineering units using the ICD\'s bit offsets, scale factor (LSB weight), sign/SSM bits, and staleness counters.',
            'Highlight hardware integration discipline: verifying parity, bus A/B redundancy switchover, and RT status word error flags with bus analyzers.',
        ],
    },
    {
        'key': 'serial_can',
        'pattern': r'\brs[- ]?232\b|\brs[- ]?422\b|\bcan\s*bus\b|\bhardware integration\b',
        'name': 'Hardware & Serial Interfaces: RS-232, RS-422 & CAN Bus',
        'default_priority': 'core',
        'primer': (
            'Simulator cockpit panels, control loaders, projectors, and motion cabinets connect over RS-232, RS-422, '
            'and CAN bus. RS-232 is single-ended point-to-point (short runs, <15 m). RS-422 uses differential balanced '
            'signaling across twisted pairs for high common-mode noise immunity up to 1,200 m and 10 Mbps. CAN Bus '
            '(ISO 11898 / CANopen / ARINC-825) provides multi-master differential messaging with non-destructive bitwise '
            'arbitration by 11-bit or 29-bit message ID (lowest ID wins priority immediately).'
        ),
        'keyConcepts': [
            'RS-232 (single-ended voltage wrt ground) vs RS-422 (differential A/B lines rejecting cockpit electromagnetic noise, 100-120 ohm termination)',
            'Linux serial programming with POSIX termios (raw mode cfmakeraw, baud rate, 8N1 framing, non-blocking poll/epoll)',
            'CAN Bus arbitration, 8-byte classic CAN vs 64-byte CAN FD frames, CRC/ACK error counters, and Linux SocketCAN (candump, cansend, ip link set can0)',
            'Hardware-software integration debugging: loopback tests, framing/baud mismatches, termination resistors, and byte-stream sync headers',
        ],
        'references': [
            {'title': 'Linux Kernel Documentation — SocketCAN Networking API', 'url': 'https://docs.kernel.org/networking/can.html'},
            {'title': 'Texas Instruments — RS-422 and RS-485 Standards Overview', 'url': 'https://www.ti.com/lit/an/slla070d/slla070d.pdf'},
        ],
        'drillQuestion': 'A cockpit panel connected over RS-422 or CAN bus drops intermittent inputs during simulator motion tests. How do you isolate hardware vs software?',
        'talkingPoints': [
            'Check physical layer first: differential termination resistors, cable shielding/grounding near motion actuators, and CAN error frame counters (ip -details link show can0).',
            'Capture raw frames at the driver boundary (SocketCAN candump or raw serial tap) with timestamps before host parsing.',
            'Verify host software reads non-blockingly with sufficient kernel RX buffer size so a busy simulation frame never drops UART/CAN FIFOs.',
        ],
    },
    {
        'key': 'ada',
        'pattern': r'\bada\b',
        'name': 'Ada Programming Language (Legacy Avionics & Mixed C++/Ada Builds)',
        'default_priority': 'desired',
        'primer': (
            'Many legacy C-130J and CV-22 Operational Flight Programs (OFPs) and mature ATD aerodynamic/avionics models '
            'were written in Ada (Ada 83/95/2012) for compile-time safety. Modern simulator upgrades frequently maintain '
            'existing Ada packages or wrap them inside C++ hosts using GCC GNAT. Key strengths are nominal strong typing '
            '(distinct numeric types cannot mix accidentally), range-constrained subtypes, explicit package specifications '
            '(.ads) separated from bodies (.adb), native tasking/protected objects, and bit-exact representation clauses.'
        ),
        'keyConcepts': [
            'Package structure: specification (.ads) defines public types/subprograms; body (.adb) holds implementation',
            'Strong nominal typing & range constraints (type Heading_Deg is range 0 .. 359;) catching out-of-bounds bugs at compile/runtime',
            'Interfacing Ada with C/C++: Interfaces.C package and pragma Import / Export / Convention (C, Symbol) in GNAT',
            'Representation clauses (for Status_Reg use record ... at 0 range 0 .. 15;) mapping directly to avionics hardware words',
        ],
        'references': [
            {'title': 'AdaCore Learn — Interactive Ada & SPARK Courses for C++/Java Developers', 'url': 'https://learn.adacore.com/'},
            {'title': 'GNAT User\'s Guide — Mixed-Language Programming (Ada & C/C++)', 'url': 'https://docs.adacore.com/live/wave/gnat_ugn/html/gnat_ugn/gnat_ugn/the_gnat_compilation_model.html'},
        ],
        'drillQuestion': 'If you inherit an Ada avionics model inside a C/C++ flight simulator build, how do you safely interface with and debug it?',
        'talkingPoints': [
            'Be candid that Ada is a ramp-up skill while demonstrating immediate familiarity with .ads/.adb separation, strong range typing, and GNAT toolchains.',
            'Use Interfaces.C and pragma Export/Import(C, ...) with flat C-compatible structs (no C++ name mangling) across the language boundary.',
            'Keep existing validated Ada math/OFP logic intact and write deterministic regression vectors comparing inputs/outputs across any refactor.',
        ],
    },
    {
        'key': 'cmake_git_vscode',
        'pattern': r'\bcmake\b|\bvscode\b|\bgit\b',
        'name': 'Build & Dev Tooling: CMake, Git & VSCode',
        'default_priority': 'core',
        'primer': (
            'Modern C/C++ simulator codebases use target-based CMake to orchestrate multi-language builds (C, C++, Ada '
            'via GNAT, code-generated ICD headers), cross-compilation toolchains, and CTest unit suites, managed in Git '
            'with VSCode remote SSH / clangd / GDB debugging against Linux simulator targets.'
        ),
        'keyConcepts': [
            'Modern target-based CMake: add_library/add_executable, target_link_libraries(PUBLIC|PRIVATE|INTERFACE), target_compile_options',
            'Out-of-source builds (cmake -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo), toolchain files, and ctest integration',
            'Git branching & air-gapped workflows: feature branches, git bisect for simulator discrepancy regressions, signed tags for Load baselines',
            'VSCode Remote-SSH + GDB / launch.json + core dump post-mortem inspection (coredumpctl / gdb bt full) without disturbing real-time runs',
        ],
        'references': [
            {'title': 'Official CMake Tutorial & Modern Target Guide', 'url': 'https://cmake.org/cmake/help/latest/guide/tutorial/index.html'},
            {'title': 'Pro Git Book — Branching, Bisect & Submodules', 'url': 'https://git-scm.com/book/en/v2'},
        ],
        'drillQuestion': 'How do you structure a CMake build for a simulator with shared hardware-interface libraries and offline simulation mocks?',
        'talkingPoints': [
            'Define clean interface targets for hardware drivers so the same avionics model links against real PCIe 1553 libraries on the rig or a software bus stub on a developer workstation.',
            'Scope include paths and compiler warnings (-Wall -Wextra -Werror) per target using PRIVATE/PUBLIC visibility rather than global directory flags.',
            'Use git bisect with automated CTest scenarios to pinpoint exact commits behind flight simulator discrepancies.',
        ],
    },
    {
        'key': 'scripting',
        'pattern': r'\bbash\b|\bpython\b|\byaml\b',
        'name': 'Scripting & Automation: Bash, Python & YAML',
        'default_priority': 'core',
        'primer': (
            'Simulator bring-up, automated discrepancy reproduction, ICD code generation, log parsing, and daily rig '
            'health checks rely heavily on Bash, Python, and YAML. Python excels at generating binary UDP/DIS/serial '
            'test stimuli (struct, socket, pytest) and parsing recorded telemetry, while Bash drives RHEL startup '
            'orchestration and YAML defines declarative rig topologies and CI pipelines.'
        ),
        'keyConcepts': [
            'Defensive Bash scripting: set -euo pipefail, quoting variables, trap cleanup handlers, and exit-code propagation',
            'Python binary protocol tooling: struct.pack/unpack for big/little-endian avionics packets, socket UDP multicast, pytest fixtures',
            'YAML schema validation, anchors, and avoiding implicit type coercion pitfalls (e.g., Norway problem / octal numbers in YAML 1.1)',
            'Automating simulator load deployment and pre-flight hardware readiness checks across multi-node simulator bays',
        ],
        'references': [
            {'title': 'Python Standard Library — struct (Binary Data) & socket Networking', 'url': 'https://docs.python.org/3/library/struct.html'},
            {'title': 'GNU Bash Reference Manual', 'url': 'https://www.gnu.org/software/bash/manual/bash.html'},
        ],
        'drillQuestion': 'Give an example of how you use Python and Bash to automate hardware/system troubleshooting or regression testing.',
        'talkingPoints': [
            'Draw directly on 4+ years of production Python, Linux automation, and YAML configuration to build repeatable packet injectors and telemetry analyzers.',
            'Explain using Python struct + UDP/serial sockets to replay recorded flight discrepancies deterministically in an automated pytest harness.',
            'Use defensive Bash scripts (set -euo pipefail) for repeatable simulator bay boot, NIC/driver checks, and log collection.',
        ],
    },
    {
        'key': 'cicd',
        'pattern': r'\bci\s*/\s*cd\b|\bpipelines?\b',
        'name': 'CI/CD Pipelines & Automated Testing in Regulated Enclaves',
        'default_priority': 'core',
        'primer': (
            'Defense training programs operate CI/CD pipelines (GitLab CI, Jenkins) inside classified or restricted '
            'enclaves without public internet access. Pipelines compile C/C++/Ada loads, run static security scans '
            '(SonarQube/Fortify/Coverity), execute Software-in-the-Loop (SIL) unit/integration tests, and package '
            'version-pinned simulator releases ready for Hardware-in-the-Loop (HIL) Air Force acceptance testing.'
        ),
        'keyConcepts': [
            'Air-gapped pipeline design: internal artifact mirrors (Nexus/Artifactory), pinned compiler containers, reproducible builds',
            'Staged verification: fast compile + static analysis + CTest/pytest SIL tests on every merge request -> nightly HIL rig smoke tests',
            'Configuration Management (CM) & traceability: linking every code change to a simulator Discrepancy Report (DR) and test artifact',
            'DevSecOps & DoD RMF compliance: SAST, SBOM generation, and container/OS STIG checks prior to lab deployment',
        ],
        'references': [
            {'title': 'GitLab CI/CD Pipeline Architecture & Air-Gapped Runners', 'url': 'https://docs.gitlab.com/ee/ci/'},
            {'title': 'DoD Enterprise DevSecOps Reference Design', 'url': 'https://dodcio.defense.gov/Library/'},
        ],
        'drillQuestion': 'How do you design a reliable CI/CD pipeline when the target environment is an air-gapped flight simulator lab with physical hardware?',
        'talkingPoints': [
            'Connect directly to your submitted résumé experience running GitLab, Jenkins, Argo CD, and secure regulated GovCloud/DoD delivery.',
            'Decouple hardware-abstraction layers so 90% of logic runs in fast Software-in-the-Loop (SIL) CI runners on every commit.',
            'Produce immutable, checksummed release bundles with full Discrepancy Report traceability for scheduled Hardware-in-the-Loop (HIL) bay verification.',
        ],
    },
    {
        'key': 'virtualization',
        'pattern': r'\bvsphere\b|\besxi\b|\bhyper[- ]v\b',
        'name': 'Virtualization & Hypervisors: VMware vSphere / ESXi & Hyper-V',
        'default_priority': 'desired',
        'primer': (
            'Modern Aircrew Training Device back-end racks consolidate Instructor Operator Stations, database/after-action '
            'review servers, tactical environment generators, and non-hard-RT nodes onto VMware vSphere / ESXi or '
            'Microsoft Hyper-V clusters. Simulator virtualization requires strict latency tuning so hypervisor scheduling '
            'never starves time-sensitive guest VMs.'
        ),
        'keyConcepts': [
            'Type-1 bare-metal hypervisors (ESXi, Hyper-V): vSwitch VLAN segmentation between IOS, IG, Host, and DIS tactical networks',
            'Low-latency VM tuning: 100% RAM reservation (zero ballooning/swapping), dedicated CPU affinity / NUMA alignment, latency-sensitivity High',
            'PCIe passthrough (VMDirectPath I/O on ESXi, Discrete Device Assignment on Hyper-V) for direct hardware/GPU/bus card access',
            'Baseline VM snapshots & golden templates for rapid simulator bay rollback between student training sorties',
        ],
        'references': [
            {'title': 'VMware vSphere Documentation & Low-Latency VM Tuning', 'url': 'https://techdocs.broadcom.com/us/en/vmware-cis/vsphere.html'},
            {'title': 'Microsoft Learn — Windows Server Hyper-V Architecture & Performance', 'url': 'https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/hyper-v-overview'},
        ],
        'drillQuestion': 'What hypervisor settings are critical when hosting time-sensitive simulator support VMs on VMware ESXi or Hyper-V?',
        'talkingPoints': [
            'Reserve 100% of guest memory to eliminate hypervisor ballooning/swapping, disable CPU overcommitment, and align vCPUs to a single physical NUMA node.',
            'Use VMXNET3 / SR-IOV or PCIe passthrough (VMDirectPath I/O) when low-jitter network or hardware card access is required.',
            'Use golden snapshots and Infrastructure-as-Code templates so training bays can revert cleanly to a certified software Load in minutes.',
        ],
    },
    {
        'key': 'containers',
        'pattern': r'\bcontainerization\b|\bdocker\b|\bpodman\b|\bkubernetes\b',
        'name': 'Containerization on Enterprise Linux (Docker & RHEL Podman)',
        'default_priority': 'desired',
        'primer': (
            'Containerization packages build environments, CI runners, synthetic threat/mission servers, and supporting '
            'microservices reproducibly across development labs and Hurlburt Field training bays. On STIG-hardened RHEL 8/9, '
            'daemonless rootless Podman (with systemd Quadlet integration) is standard alongside Docker/OCI images.'
        ),
        'keyConcepts': [
            'Docker vs daemonless rootless Podman on RHEL 8/9 (OCI-compatible CLI, no root daemon attack surface, SELinux container_t labels)',
            'Passing host resources into simulator containers: --network=host for low-overhead UDP multicast, --device for serial/hardware nodes, --cap-add=SYS_NICE',
            'Air-gapped OCI image workflows: skopeo / podman save & load, private registry mirroring, digest pinning',
            'Knowing the boundary: use containers for build toolchains, IOS services, and SIL tests; keep hard-RT kernel driver loops bare-metal or RT-tuned',
        ],
        'references': [
            {'title': 'Red Hat RHEL 9 — Building, Running, and Managing Containers (Podman)', 'url': 'https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/building_running_and_managing_containers/index'},
            {'title': 'Podman Official Documentation', 'url': 'https://docs.podman.io/en/latest/'},
        ],
        'drillQuestion': 'Where does containerization add the most value in a flight simulator lifecycle, and what caveats apply on RHEL?',
        'talkingPoints': [
            'Leverage your direct Docker, Kubernetes, and RHEL background: containers eliminate "works on my workstation" compiler/library drift across C++/Ada builds and SIL test rigs.',
            'On STIG-hardened RHEL, run rootless Podman managed by systemd units with explicit SELinux :Z volume labels and digest-pinned air-gapped images.',
            'For low-jitter UDP multicast (DIS/HLA), use host networking (--network=host) and avoid overlay NAT bridges on real-time data paths.',
        ],
    },
    {
        'key': 'windows_networking',
        'pattern': r'\bnetwork troubleshooting\b|\bwindows server\b',
        'name': 'Windows Server / Desktop & Simulator Network Troubleshooting',
        'default_priority': 'desired',
        'primer': (
            'A flight simulator bay is a closed heterogeneous LAN linking RHEL real-time hosts with Windows Server / '
            'Windows Desktop nodes (often running visual Image Generators, Instructor Operator Stations, brief/debrief '
            'stations, and Active Directory). Troubleshooting spans TCP/IP, low-latency UDP unicast/multicast (DIS IEEE '
            '1278.1 / HLA IEEE 1516), VLANs, NIC offloads, and Windows/Linux firewall & routing rules.'
        ),
        'keyConcepts': [
            'UDP unicast/multicast vs TCP in simulators: why real-time state broadcasts (DIS Entity State PDUs) use UDP (no head-of-line TCP retransmit stall)',
            'Packet & socket diagnostics: tcpdump, Wireshark DIS/UDP dissectors, ss -ulnp, netstat, ip route, ethtool ring/drop counters,arp/VLAN checks',
            'Multicast pitfalls across Linux & Windows: IGMP snooping on lab switches, reverse-path filtering (rp_filter) on multi-homed RHEL hosts, Windows Defender Firewall profiles',
            'Windows Server / Desktop sustainment in closed enclaves: Event Viewer, Services, Group Policy (GPO), and time sync (NTP/PTP) across Host and IG',
        ],
        'references': [
            {'title': 'Wireshark User\'s Guide — Capturing & Analyzing UDP / Multicast Traffic', 'url': 'https://www.wireshark.org/docs/wsug_html_chunked/'},
            {'title': 'Red Hat — RHEL Networking, Multi-Homed Routing & Multicast Guide', 'url': 'https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/configuring_and_managing_networking/index'},
        ],
        'drillQuestion': 'The RHEL flight host is transmitting UDP multicast state packets, but a Windows Image Generator node in the bay sees nothing. Walk through your troubleshooting steps.',
        'talkingPoints': [
            'Verify egress on the RHEL host first with tcpdump -ni <iface> udp port <port> to confirm packets leave the expected NIC (multi-homed simulator hosts often route 224.0.0.0/4 out the wrong interface!).',
            'Check switch VLAN membership and IGMP snooping, then run Wireshark on the Windows IG NIC before and after Windows Firewall enclave rules.',
            'Confirm MTU consistency (jumbo vs 1500-byte frames causing silent UDP fragment drops),rp_filter settings, and NTP/PTP clock alignment.',
        ],
    },
]


def load_submitted_application(posting_id: int, base_dir: Path | None = None) -> dict | None:
    root = (base_dir or config.DATA_DIR) / 'applications'
    if not root.is_dir():
        return None
    matches = sorted(root.glob(f'*__{posting_id}'))
    if not matches:
        return None
    folder = matches[-1]
    app_file = folder / 'application.json'
    if not app_file.is_file():
        return None
    try:
        raw = json.loads(app_file.read_text(encoding='utf-8'))
    except Exception:
        return None
    gen_resume = (raw.get('generated') or {}).get('resume') or {}
    removed = [
        str(p.get('claim') or '').strip()
        for p in ((raw.get('claims_check') or {}).get('problems') or [])
        if isinstance(p, dict) and p.get('action') == 'removed' and p.get('claim')
    ]
    receipt = {}
    receipt_file = folder / 'apply-receipt.json'
    if receipt_file.is_file():
        try:
            receipt = json.loads(receipt_file.read_text(encoding='utf-8'))
        except Exception:
            receipt = {}
    attempts = receipt.get('attempts') if isinstance(receipt.get('attempts'), list) else []
    last_attempt = attempts[-1] if attempts else {}
    return {
        'folder': folder.name,
        'headline': str(gen_resume.get('headline') or '').strip()[:300],
        'summary': str(gen_resume.get('summary') or '').strip()[:1200],
        'skills': [str(s).strip()[:300] for s in (gen_resume.get('skills') or []) if str(s).strip()][:12],
        'claimsRemoved': list(dict.fromkeys(removed))[:10],
        'submittedAt': str(last_attempt.get('endedAt') or '').strip() or None,
        'submissionProof': str(last_attempt.get('reason') or '').strip()[:300] or None,
        'hasResumePdf': (folder / 'Resume_ATS.pdf').is_file(),
        'hasCoverPdf': (folder / 'CoverLetter.pdf').is_file(),
    }


def _resume_corpus_text(saved: dict, submitted: dict | None) -> tuple[str, str]:
    sub_parts = []
    if submitted:
        sub_parts.extend([submitted.get('headline', ''), submitted.get('summary', '')])
        sub_parts.extend(submitted.get('skills') or [])
    prof_parts = [json.dumps(saved.get('skills') or {}), json.dumps(saved.get('certifications') or [])]
    for role in (saved.get('roles') or [])[:20]:
        prof_parts.append(str(role.get('title') or ''))
        for item in (role.get('deliverables') or [])[:12]:
            prof_parts.append(item if isinstance(item, str) else str((item or {}).get('story') or ''))
    return ' '.join(sub_parts).lower(), ' '.join(prof_parts).lower()


def _assess_readiness(entry: dict, sub_text: str, prof_text: str, removed_lower: set[str]) -> tuple[str, str]:
    pat = entry['pattern']
    key = entry['key']
    on_sub = bool(sub_text and re.search(pat, sub_text, re.I))
    on_prof = bool(prof_text and re.search(pat, prof_text, re.I))
    if key == 'cpp' and ('c++' in removed_lower or not (on_sub or on_prof)):
        return ('gap', 'Not claimed on your submitted résumé (Career stripped unverified C++ claims) — study RAII, deterministic memory, and fixed-width bit packing, and bridge from your 11+ years of Java/Python systems engineering.')
    if key == 'ada' and not (on_sub or on_prof):
        return ('gap', 'Not on your submitted résumé — desired legacy sustainment skill. Learn .ads/.adb package specs, strong range types, and GNAT pragma Import/Export(C) interfacing.')
    if key == 'avionics_bus' and on_sub:
        return ('direct', 'MIL-STD-1553 and Hardware Integration appear directly on your submitted résumé; review ARINC-429 32-bit label/SSM framing alongside 1553B BC/RT/BM command-response cycles.')
    if key in ('virtualization', 'windows_networking') and not on_sub:
        return ('transferable', 'Your submitted résumé highlights enterprise Linux/cloud infrastructure, Kubernetes/IaC, and network/ops leadership — map those directly to ESXi/Hyper-V latency tuning and RHEL<->Windows UDP multicast troubleshooting.')
    if on_sub:
        return ('direct', 'Featured directly on the résumé Lockheed Martin / the hiring team reviewed — be ready with concrete architecture examples and hands-on commands.')
    if on_prof:
        return ('transferable', 'Supported by your recorded career history — connect your production systems experience directly to the simulator lab environment.')
    return ('gap', 'Not yet documented in your recorded profile — review the primer and official references below and frame your ramp-up plan candidly.')


def _priority_in_jd(description: str, pattern: str, default_priority: str) -> str:
    lower = description.lower()
    split_pos = lower.find('desired skills')
    if split_pos == -1:
        split_pos = lower.find('preferred qualifications')
    if split_pos > 0:
        basic = description[:split_pos]
        if re.search(pattern, basic, re.I):
            return 'core'
        if re.search(pattern, description[split_pos:], re.I):
            return 'desired'
    return default_priority


def build_technologies(job: dict, saved: dict, submitted: dict | None = None) -> list[dict]:
    desc = f"{job.get('title', '')}\n{job.get('description', '')}"
    sub_text, prof_text = _resume_corpus_text(saved or {}, submitted)
    removed_lower = {c.lower() for c in ((submitted or {}).get('claimsRemoved') or [])}
    matched = []
    for entry in CATALOG:
        if re.search(entry['pattern'], desc, re.I):
            readiness, bridge = _assess_readiness(entry, sub_text, prof_text, removed_lower)
            matched.append({
                'id': f"t{len(matched) + 1}",
                'key': entry['key'],
                'name': entry['name'],
                'priority': _priority_in_jd(desc, entry['pattern'], entry['default_priority']),
                'readiness': readiness,
                'resumeBridge': bridge,
                'primer': entry['primer'],
                'keyConcepts': list(entry['keyConcepts']),
                'references': list(entry['references']),
                'drillQuestion': entry['drillQuestion'],
                'talkingPoints': list(entry['talkingPoints']),
            })
    if matched:
        return matched[:14]
    return _fallback_technologies(job, sub_text, prof_text)


def _fallback_technologies(job: dict, sub_text: str, prof_text: str) -> list[dict]:
    title = str(job.get('title') or 'this role').strip()
    tokens = []
    for tok, label, url in [
        ('python', 'Python Software Development', 'https://docs.python.org/3/'),
        ('java', 'Java & JVM Architecture', 'https://docs.oracle.com/en/java/'),
        ('typescript', 'TypeScript & Node.js Systems', 'https://www.typescriptlang.org/docs/'),
        ('sql', 'Relational Databases & SQL', 'https://www.postgresql.org/docs/'),
        ('aws', 'Cloud Infrastructure (AWS)', 'https://docs.aws.amazon.com/'),
    ]:
        if re.search(rf'\b{tok}\b', f"{title} {job.get('description', '')}", re.I):
            direct = tok in sub_text or tok in prof_text
            tokens.append({
                'id': f"t{len(tokens) + 1}",
                'key': tok,
                'name': label,
                'priority': 'core',
                'readiness': 'direct' if direct else 'gap',
                'resumeBridge': 'Listed in your recorded experience.' if direct else 'Review core concepts and frame transferable experience honestly.',
                'primer': f'Core technical domain referenced in {title}. Review architecture patterns, failure modes, and testing practices.',
                'keyConcepts': ['Core language/platform idioms and standard library fundamentals', 'Testing, debugging, and production observability'],
                'references': [{'title': f'{label} Official Documentation', 'url': url}],
                'drillQuestion': f'Describe a real problem you solved using {label}, or how you would ramp up on it for {title}.',
                'talkingPoints': ['Anchor on concrete recorded deliverables and state any gaps transparently.'],
            })
    return tokens[:12]
