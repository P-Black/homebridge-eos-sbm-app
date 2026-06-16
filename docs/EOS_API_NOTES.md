# EOS API notes

The plugin uses the local WEB@Sauna / EOS SBM-App HTTP API.

Observed endpoints:

```text
GET  /__/usr/eos/is
GET  /__/usr/eos/setdev
POST /__/usr/eos/setcld
```

Observed status fields:

| Field | Meaning |
|---|---|
| `S` | Operating state: 0 inactive, 1 Finnish, 2 BIO, 3 after burner, 4 fault |
| `T` | Current temperature |
| `H` | Current humidity |
| `Lxd` | Light state |
| `Sxd` | Sauna/heater state |
| `Vxd` | Vaporizer/BIO state |
| `Cxd` | Auxiliary output / Lüftung state |
| `AHxd` | After-burner/Nachlauf state |
| `Td` | Target temperature |
| `Hd` | Target humidity |

Observed command fields:

| Field | Meaning |
|---|---|
| `Lxc` | Light on/off |
| `Sxc` | Sauna/heater on/off |
| `Vxc` | Vaporizer/BIO on/off |
| `Cxc` | Auxiliary output / Lüftung on/off |
| `AHxc` | After-burner off command |
| `Tc` | Target temperature |
| `Hc` | Target humidity |

Command example:

```bash
curl -X POST http://10.0.0.186/__/usr/eos/setcld --data-binary $'{"Cxc":1}\r\n'
```
