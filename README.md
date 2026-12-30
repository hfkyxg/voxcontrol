<div align="center">

# 🎙️ VoxControl `SAPPHIRE`

[![Typing SVG](https://readme-typing-svg.demolab.com?font=Inter&weight=600&size=20&duration=3200&pause=1000&color=38BDF8&center=true&vCenter=true&width=680&lines=Espelhamento+PC+%E2%86%94+Celular+em+1080p+%2F+60fps+sem+delay;Separe+Voz%2C+Efeitos+e+M%C3%BAsica+em+Tempo+Real;Di%C3%A1logos+n%C3%ADtidos+sem+explos%C3%B5es+estourando+de+madrugada)](https://github.com/hfkyxg/voxcontrol)

<p>
  <img src="https://img.shields.io/badge/1080p-60FPS%20Fluido-3B82F6?style=for-the-badge&logo=webrtc&logoColor=white" alt="1080p 60FPS" />
  <img src="https://img.shields.io/badge/WebRTC-Zero%20Delay-38BDF8?style=for-the-badge" alt="WebRTC Zero Delay" />
  <img src="https://img.shields.io/badge/DSP-3%20Faixas%20Em%20Tempo%20Real-0EA5E9?style=for-the-badge" alt="DSP 3 Faixas" />
  <img src="https://img.shields.io/badge/Node.js-Zero%20Deps-10B981?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js Zero Deps" />
  <img src="https://img.shields.io/badge/PWA-PC%20%E2%86%94%20Celular-6366F1?style=for-the-badge" alt="PWA PC e Celular" />
  <img src="https://img.shields.io/badge/OWASP-Hardened-0F172A?style=for-the-badge" alt="OWASP Hardened" />
</p>

**Assista ao que está rodando no seu computador direto no celular — com controle total sobre Voz (Diálogos), Efeitos (SFX) e Música em tempo real.**

</div>

---

## 📸 Aplicação na Prática

<div align="center">

| Espelhamento ao Vivo (`1920×1080`) & Controle Remoto | Identidade Visual Sapphire OLED |
| :---: | :---: |
| <img src="assets/voxcontrol-live.png" alt="VoxControl Live Mirroring" width="460" /> | <img src="assets/voxcontrol-hero.png" alt="VoxControl Hero" width="460" /> |
| *Captura real do player espelhando mídia com conexão ativa entre dispositivos* | *Interface minimalista focada em contraste, clareza e resposta imediata* |

</div>

---

## 🎯 A Dor que o VoxControl Resolve

| Sem VoxControl | Com VoxControl |
| :--- | :--- |
| 🔇 Diálogos baixos e abafados em filmes e séries | 🗣️ **Voz até 250%** com isolamento vocal em cascata (`280 Hz – 3.2 kHz`) |
| 💥 Explosões e trilhas estourando o volume de madrugada | 🌙 **Modo Noturno + Auto-Ducking** que abaixa efeitos quando alguém fala |
| 📱 Levantar do sofá para pausar, voltar ou ajustar o PC | 🎛️ **Controle completo pelo celular** sincronizado em menos de `2 ms` |
| 🐢 Espelhamento travado, pixelado ou com atraso de áudio | ⚡ **1080p @ 60fps (`12 Mbps`)** com `playoutDelayHint = 0` e `contentHint = "motion"` |
| 🔊 Áudio preso em um único aparelho | 🔀 **Escolha a saída**: toque no **Celular**, no **PC** ou em **Ambos** |

---

## 🎚️ Mixer de 3 Faixas & Perfis Rápidos

Controle cada camada do som de forma independente enquanto assiste:

- **🗣️ Voz (`0% – 250%`)**: Realça falas e diálogos com filtro passa-banda 24 dB/oct.
- **💥 Efeitos / SFX (`0% – 200%`)**: Controla impactos, tiros, explosões e graves.
- **🎵 Música (`0% – 200%`)**: Controla trilha sonora e ambiência sem abafar quem fala.
- **🎙️ Priorizar Diálogos (Auto-Ducking)**: Detector de voz em tempo real que reduz música e efeitos automaticamente para `35%` durante as falas.
- **🔁 Bypass (A/B)**: Compare instantaneamente o áudio original com o áudio processado.

| Perfil | Objetivo |
| :--- | :--- |
| **Equilibrado** | Ganho padrão (`100%`) com clareza vocal leve |
| **Só Voz** | Máxima nitidez de diálogos reduzindo música e efeitos |
| **Modo Noturno** | Compressão rápida (`-28 dB / 12:1`) contra picos de madrugada |
| **Cinema** | Presença envolvente mantendo diálogos sempre à frente |

---

## 🧩 Arquitetura & Recursos (Clique para expandir)

<details>
<summary><b>⚡ Arquitetura de Latência Zero (Diagrama)</b></summary>

<br />

```mermaid
flowchart LR
    A[PC: Streaming / Vídeo] -->|1080p @ 60fps| B[Motor DSP 3-Stem]
    B -->|Voz / SFX / Música| C[WebRTC LAN 12 Mbps]
    C -->|playoutDelayHint = 0| D[Celular: Player 60fps]
    D -->|WebSocket < 2ms| E[Servidor Node.js]
    E -->|STATE_SYNC / MEDIA_CMD| A
```

</details>

<details>
<summary><b>🎬 Player Estilo Streaming & Tela Cheia</b></summary>

- **Tela Cheia Imersiva**: HUD em 3 zonas com controles de **Play/Pause**, **-10s**, **+10s**, **Pular Abertura (+85s)**, **Velocidade** e **Travar Tela**.
- **Modo Flutuar (Picture-in-Picture)**: Continue assistindo em janela flutuante mesmo ao minimizar o navegador ou usar outros apps no celular.
- **Ajustes de Imagem**: **Realce HD**, **Preencher / Zoom Cinema**, **Brilho**, **Contraste** e **Saturação** sincronizados.

</details>

<details>
<summary><b>🔒 Segurança & Privacidade na Rede Local</b></summary>

- **100% Local**: Tudo roda direto no seu Wi-Fi, sem nuvem externa e sem depender de serviços de terceiros.
- **Isolamento por Sala (`?room=`)**: Cada sessão pode ser isolada por sala, com validação de entrada, *rate limiting* e cabeçalhos **OWASP** (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `Cache-Control: no-store`).

</details>

---

## 🚀 Como Usar em 3 Passos

1. **Inicie o servidor**:
   ```powershell
   cd receiver-node
   node server.js
   ```
2. **Abra no PC**: acesse `http://localhost:8080`, clique em **Capturar Streaming** (ou **Abrir Vídeo**) e selecione a guia com áudio.
3. **Conecte o Celular**: no mesmo Wi-Fi, escaneie o **QR Code** na aba **Dispositivos** (ou abra o link LAN exibido) e aceite a conexão.

---

## 🧪 Testes Automatizados

```powershell
node tests/verify.mjs
```

<div align="center">
  <sub>Desenvolvido por <a href="https://github.com/hfkyxg">hfkyxg</a> • Sapphire Edition</sub>
</div>
