# VoxControl

**Espelhamento PC ↔ Celular em 1080p / 60fps sem delay + Mixer de Áudio em Tempo Real.**

Assista ao que está passando no seu computador direto no celular (ou controle o PC à distância), separando **Voz (Diálogos)**, **Efeitos (SFX)** e **Música** em tempo real enquanto assiste.

![VoxControl Live](assets/voxcontrol-live.png)

## Principais Recursos

- **Espelhamento 1080p @ 60fps Sem Delay**: Transmissão WebRTC LAN configurada com `12 Mbps`, `contentHint = "motion"`, `degradationPreference = "maintain-framerate"` e `playoutDelayHint = 0` para fluidez máxima.
- **Mixer de 3 Faixas em Tempo Real**:
  - **Voz (até 250%)**: Isolamento vocal em cascata 24 dB/oct (`280 Hz – 3.2 kHz`).
  - **Efeitos (SFX)**: Controle independente de explosões e impactos.
  - **Música**: Controle independente de trilha sonora e ambiência.
  - **Priorizar Diálogos (Auto-Ducking)**: Abaixa música e efeitos automaticamente quando alguém fala.
- **Modos Rápidos**: `Equilibrado`, `Só Voz`, `Modo Noturno`, `Cinema` e `Bypass (A/B)`.
- **Escolha Onde o Áudio Toca**: Alterne livremente entre **Celular**, **PC** ou **Ambos**.
- **Player Estilo Streaming**: Tela cheia com HUD completo, `-10s`, `+10s`, `Pular Abertura (+85s)`, velocidade, brilho, contraste, saturação e modo **Flutuar (Picture-in-Picture)**.

## Como Usar

1. Inicie o servidor local:
   ```powershell
   cd receiver-node
   node server.js
   ```
2. Abra `http://localhost:8080` no navegador do PC.
3. No celular (mesmo Wi-Fi), escaneie o **QR Code** na aba **Dispositivos** ou acesse o link LAN exibido.
4. No PC, clique em **Capturar Streaming** (ou **Abrir Vídeo**) e aceite a conexão do celular.

## Testes

```powershell
node tests/verify.mjs
```
