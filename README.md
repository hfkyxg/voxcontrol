<div align="center">

<img src="assets/voxcontrol-banner.png" alt="VoxControl — Espelhamento PC para Celular em 1080p 60fps" width="100%" />

<br /><br />

# VoxControl `SAPPHIRE`

**Espelhamento PC ↔ Celular em 1080p / 60fps sem delay + Mixer de Áudio em Tempo Real.**

<p>
  <img src="https://img.shields.io/badge/1080p-60FPS%20Fluido-3B82F6?style=for-the-badge" alt="1080p 60FPS" />
  <img src="https://img.shields.io/badge/WebRTC-0ms%20Delay-38BDF8?style=for-the-badge" alt="WebRTC 0ms" />
  <img src="https://img.shields.io/badge/DSP-3%20Faixas-0EA5E9?style=for-the-badge" alt="DSP 3 Faixas" />
  <img src="https://img.shields.io/badge/Node.js-Zero%20Deps-10B981?style=for-the-badge" alt="Node.js Zero Deps" />
  <img src="https://img.shields.io/badge/PWA-PC%20%E2%86%94%20Celular-6366F1?style=for-the-badge" alt="PWA" />
</p>

[Destaques](#-destaques) • [Mixer de Áudio](#-motor-de-áudio-em-3-faixas) • [Tela Cheia](#-experiência-cinema-no-celular) • [Como Usar](#-comece-em-30-segundos) • [Arquitetura](#-arquitetura--segurança)

</div>

---

## ✨ Destaques

| ⚡ Fluidez 1080p / 60fps Sem Delay | 🗣️ Diálogos Nítidos até 250% | 📱 Controle Total pelo Celular |
| :--- | :--- | :--- |
| Transmissão WebRTC LAN configurada em `12 Mbps`, `contentHint = "motion"`, `maintain-framerate` e `playoutDelayHint = 0`. | Separação em tempo real de **Voz**, **Efeitos (SFX)** e **Música** com *Auto-Ducking* inteligente. | Pause, avance `+10s`, pule aberturas, ajuste brilho e escolha se o som toca no **Celular**, **PC** ou **Ambos**. |

---

## 🎚️ Motor de Áudio em 3 Faixas

<div align="center">
  <img src="assets/voxcontrol-mixer.png" alt="VoxControl Mixer de 3 Faixas" width="100%" />
</div>

<br />

Controle cada camada do áudio enquanto assiste, sem duplicação de som e sem atraso:

| Controle | Função |
| :--- | :--- |
| **Voz (`0% – 250%`)** | Isolamento vocal em cascata 24 dB/oct (`280 Hz – 3.2 kHz`) para falas cristalinas |
| **Efeitos / SFX (`0% – 200%`)** | Reduz ou realça explosões, tiros e impactos de grave |
| **Música (`0% – 200%`)** | Ajusta trilha sonora e ambiência de forma independente |
| **Priorizar Diálogos** | *Auto-Ducking* em tempo real que abaixa música e efeitos para `35%` quando alguém fala |
| **Bypass (A/B)** | Compara instantaneamente o áudio original com o áudio processado |

**Perfis Rápidos:** `Equilibrado` • `Só Voz` • `Modo Noturno` (compressão `-28 dB / 12:1` contra picos de madrugada) • `Cinema`

---

## 🎬 Experiência Cinema no Celular

<div align="center">
  <img src="assets/voxcontrol-fullscreen.png" alt="VoxControl Modo Tela Cheia no Celular" width="100%" />
</div>

<br />

- **HUD Tela Cheia Imersivo**: controles rápidos de **Play/Pause**, **-10s**, **+10s**, **Pular Abertura (+85s)**, **Velocidade** e **Travar Tela**.
- **Modo Flutuar (Picture-in-Picture)**: minimize o navegador e continue assistindo em janela flutuante no celular.
- **Qualidade Visual**: **Realce HD**, **Preencher / Zoom Cinema**, **Brilho**, **Contraste** e **Saturação** sincronizados.
- **Saída de Áudio Livre**: alterne a qualquer momento entre **Celular**, **PC** ou **Ambos**.

---

## 🚀 Comece em 30 Segundos

1. **Inicie o servidor local** (duplo clique em `iniciar-servidor.bat`, ou manualmente):
   ```powershell
   cd receiver-node
   node server.js
   ```
   O `.bat` libera a porta no Firewall (se executado como administrador), exibe o endereço `http://IP:8080` para digitar no celular e monitora mudanças de IP da rede em tempo real.
2. **Abra no PC**: acesse `http://localhost:8080`, clique em **Capturar Streaming** (ou **Abrir Vídeo**) e marque compartilhar áudio da guia.
3. **Conecte o Celular**: no mesmo Wi-Fi, escaneie o **QR Code** na aba **Dispositivos** ou acesse o link LAN exibido.

Para validar todos os endpoints e a sincronização WebSocket (`< 2 ms`):
```powershell
node tests/verify.mjs
```

---

## 🧩 Arquitetura & Segurança

<details>
<summary><b>Ver diagrama de latência zero e camadas de proteção</b></summary>

<br />

```mermaid
flowchart LR
    A[PC: Streaming / Vídeo] -->|1080p @ 60fps| B[Motor DSP 3-Stem]
    B -->|Voz / SFX / Música| C[WebRTC LAN 12 Mbps]
    C -->|playoutDelayHint = 0| D[Celular: Player 60fps]
    D -->|WebSocket < 2ms| E[Servidor Node.js]
    E -->|STATE_SYNC / MEDIA_CMD| A
```

- **100% Local**: todo o tráfego fica na sua rede Wi-Fi, sem nuvem externa.
- **Segurança OWASP**: isolamento por sala (`?room=`), *rate limiting*, sanitização de estado e cabeçalhos `CSP`, `X-Frame-Options: DENY`, `nosniff` e `Cache-Control: no-store`.

</details>

<div align="center">
  <br />
  <sub>Desenvolvido por <a href="https://github.com/hfkyxg">hfkyxg</a> • VoxControl Sapphire</sub>
</div>
