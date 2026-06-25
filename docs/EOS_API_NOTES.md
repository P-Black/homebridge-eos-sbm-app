# EOS SBM-App local API notes

The EOS SBM-App / WEB@Sauna module exposes local HTTP endpoints used by its web interface.

Common read endpoints:

```text
/__/usr/eos/is
/__/usr/eos/setdev
/__/usr/eos/cfg
```

Command endpoint:

```text
/__/usr/eos/setcld
```

Commands are sent as raw JSON followed by CRLF, for example:

```bash
curl -X POST http://10.0.0.186/__/usr/eos/setcld --data-binary $'{"Sxc":1}\r\n'
```

Important fields:

| Field | Meaning |
|---|---|
| `S` | EOS state: inactive, Finnish, BIO, after-burner, fault |
| `T` | Current temperature |
| `H` | Current humidity |
| `Sxd` / `Sxc` | Sauna/heater status and command |
| `Vxd` / `Vxc` | Vaporizer/BIO status and command |
| `Lxd` / `Lxc` | Light status and command |
| `Ld` / `Lc` | Light brightness status and command |
| `Cxd` / `Cxc` | Lüftung auxiliary output status and command |
| `AHxd` / `AHxc` | After-burner / after-run status and command |
| `Td` / `Tc` | Target temperature status and command |
| `Hd` / `Hc` | Target humidity status and command |

The plugin deliberately avoids exposing network configuration, reboot, save configuration or factory restore commands to HomeKit.
