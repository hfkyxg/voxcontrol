<div align="center">

# 🎙️ VoxControl

### Controle Universal de Áudio em Tempo Real — Voz, Efeitos (SFX) & Música

<a href="https://github.com/hfkyxg/voxcontrol">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&duration=3000&pause=1000&color=FFFFFF&center=true&vCenter=true&width=700&lines=Ou%C3%A7a+cada+di%C3%A1logo+com+clareza+cristalina+(at%C3%A9+400%25).;Controle+Voz%2C+Efeitos+(SFX)+e+M%C3%BAsica+separadamente.;Tela+cheia+4K%2F60fps+e+controle+pelo+celular+na+mesma+rede." alt="VoxControl Typing Animation" />
</a>

<p>
  <img src="https://img.shields.io/badge/Web_Audio_API-DSP_em_Tempo_Real-000000?style=for-the-badge&logo=webaudio&logoColor=white" alt="Web Audio API" />
  <img src="https://img.shields.io/badge/PWA-iOS_%26_Android-141416?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA" />
  <img src="https://img.shields.io/badge/Node.js-Zero_Depend%C3%AAncias-10B981?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Chrome_Extension-Manifest_V3-F59E0B?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Extension" />
  <img src="https://img.shields.io/badge/4K_60fps-Tela_Cheia_F11-FFFFFF?style=for-the-badge" alt="4K 60fps" />
</p>

<br />

<img src="./assets/voxcontrol-hero.png" alt="VoxControl Interface OLED e Modo Cinema" width="100%" />

</div>

---

## 🎯 Antes vs Depois

| Situação | Sem VoxControl | Com VoxControl |
| :--- | :--- | :--- |
| **Diálogo baixo + Explosão alta** | Você aumenta o volume na fala e leva um susto na explosão | **Voz até 400%** + **Efeitos (SFX)** reduzidos + **Modo Noturno** |
| **Trilha sonora abafando a fala** | Impossível separar música de voz na TV/streaming | **Música** controlada em faixa própria sem afetar a voz |
| **Assistir no navegador** | Precisa alternar abas para ajustar som | **Tela Cheia F11 (4K/60fps)** com HUD flutuante e **Realce HD** |
| **Controlar a TV pelo celular** | Depende de controle remoto físico limitado | **QR Code na mesma rede Wi-Fi** com sincronização < 1 ms |

---

## 🎛️ 3 Faixas Independentes + 4 Modos Instantâneos

- **🗣️ Voz (`0%` a `400%`):** isola o canal central (`300 Hz – 3.4 kHz`) com realce de presença em `2.5 kHz` para destacar falas e sussurros.
- **💥 Efeitos / SFX (`0%` a `200%`):** controla sub-graves (`< 200 Hz`, explosões) e transientes agudos (`> 4 kHz`, impactos).
- **🎵 Música (`0%` a `200%`):** controla a ambiência e trilha sonora estéreo (*Side*).
- **🔊 Volume Geral (`Master`):** saída final protegida por **Limitador Anti-Distorção (`-1 dB`)**.
- **⚡ 4 Modos em 1 Toque:** `Equilibrado`, `Só Voz`, `Modo Noturno` (compressor 12:1) e `Cinema`.

### ⌨️ Atalhos de Teclado (Desktop)
`1` Equilibrado · `2` Só Voz · `3` Modo Noturno · `4` Cinema · `B` Bypass (A/B) · `F` Tela Cheia · **Duplo clique** em qualquer slider reseta para `100%`.

---

<div align="center">
  <img src="./assets/voxcontrol-multidevice.png" alt="Controle Multi-Dispositivo via Wi-Fi" width="88%" />
</div>

## 🧠 Arquitetura em Tempo Real

```mermaid
flowchart LR
  SRC["Streaming / Vídeo / Aba"] -->|"Estéreo L + R"| MS["Matriz Mid-Side + Crossover"]
  MS -->|"Mid Vocal (300Hz-3.4kHz)"| VOZ["Voz (0-400% + Presença)"]
  MS -->|"Sub <200Hz + Agudos >4kHz"| SFX["Efeitos SFX (0-200%)"]
  MS -->|"Side Estéreo"| MUS["Música (0-200%)"]
  VOZ --> COMP["Compressor Noturno + Limitador (-1 dB)"]
  SFX --> COMP
  MUS --> COMP
  COMP --> OUT["Saída 48kHz (< 5 ms)"]
  PHONE["Celular / TV (Wi-Fi)"] <-->|"WebSocket JSON (8765)"| COMP
```

---

## 🚀 Como Usar em 30 Segundos

```powershell
cd receiver-node
node server.js
```
Abra no navegador:
- **Computador:** `http://localhost:8080`
- **Celular / TV (mesmo Wi-Fi):** escaneie o **QR Code** na aba *Dispositivos & TV* ou acesse o link LAN exibido no terminal.

<details>
<summary><b>📺 Extensão para Netflix, YouTube, Prime Video (Chrome / Edge)</b></summary>

1. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e selecione `browser-extension/`.
3. Dê play em qualquer vídeo e ajuste **Voz**, **Efeitos** e **Música** pelo ícone do **VoxControl**.

</details>

<details>
<summary><b>💻 Receptor Desktop (Python) & Android TV (Kotlin)</b></summary>

- **Python (`receiver-desktop/`):** `pip install -r requirements.txt && python server.py`
- **Android TV (`receiver-android-tv/`):** serviço global via `DynamicsProcessing` (`audioSession = 0`) + mDNS (`NsdManager`).

</details>

---

## 👤 Autor

Desenvolvido por **[Frank Hepfener Fernandes](https://github.com/hfkyxg)**.
