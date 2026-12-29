<div align="center">

# 🎙️ VoxControl

### Controle Universal de Áudio em Tempo Real — Diálogos, Música & Efeitos Sonoros

<a href="https://github.com/hfkyxg/voxcontrol">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&duration=3000&pause=1000&color=38BDF8&center=true&vCenter=true&width=680&lines=Ou%C3%A7a+cada+di%C3%A1logo+com+clareza+cristalina.;Reduza+explos%C3%B5es+e+efeitos+sem+perder+a+imers%C3%A3o.;Funciona+em+TVs%2C+celulares%2C+notebooks+e+qualquer+streaming." alt="VoxControl Typing Animation" />
</a>

<p>
  <img src="https://img.shields.io/badge/Web_Audio_API-DSP_em_Tempo_Real-38BDF8?style=for-the-badge&logo=webaudio&logoColor=white" alt="Web Audio API" />
  <img src="https://img.shields.io/badge/PWA-iOS_%26_Android-6366F1?style=for-the-badge&logo=pwa&logoColor=white" alt="PWA" />
  <img src="https://img.shields.io/badge/Node.js-Zero_Depend%C3%AAncias-22C55E?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Chrome_Extension-Manifest_V3-F59E0B?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Extension" />
  <img src="https://img.shields.io/badge/Python_%26_Kotlin-Desktop_%26_Android_TV-A855F7?style=for-the-badge" alt="Python e Kotlin" />
</p>

</div>

---

## 🎯 O Problema que o VoxControl Resolve

Você já precisou aumentar o volume da TV para entender o que os personagens estão falando e, segundos depois, levou um susto com uma explosão ou música alta?

O **VoxControl** resolve isso separando e processando o áudio em **tempo real (< 20 ms de latência)**, permitindo que você **priorize a voz dos personagens**, **controle a música e os efeitos sonoros (SFX)** de forma independente e ative o **Modo Noturno** em qualquer dispositivo ou plataforma de streaming.

---

## ✨ Diferenciais

- **⚡ Latência Ultra-Baixa (< 20 ms):** Processamento DSP matemático puro (sem GPU, sem IA pesada), garantindo **zero atraso de *lip-sync*** entre vídeo e áudio.
- **🌐 100% Universal:** Funciona com **Netflix, YouTube, Prime Video, Disney+, Max, Twitch**, arquivos locais, TVs, celulares (iOS Safari / Android Chrome), notebooks e projetores.
- **📱 Zero-Config & Multi-Dispositivo:** Controle pelo celular na mesma rede Wi-Fi com sincronização instantânea via WebSocket (`SET_PARAMS` / `STATE_SYNC`).
- **🪶 Leve e Imediato:** O servidor Node.js (`receiver-node`) roda com **zero dependências externas**.

---

## 🎛️ Funcionalidades Principais

| Recurso | Descrição |
| :--- | :--- |
| 🗣️ **Voz / Diálogos (Canal Mid)** | Isola e amplifica/atenua as falas centralizadas na mixagem estéreo (`0%` a `200%`). |
| 🎵 **Música & Efeitos (Canal Side)** | Controla separadamente trilhas sonoras, ambiência e explosões (`0%` a `200%`). |
| ✨ **Clareza Vocal (3 kHz)** | Filtro *peaking* de presença para destacar consoantes e dicção (`-6 dB` a `+12 dB`). |
| 🌙 **Modo Noturno (Compressão)** | Compressor dinâmico que nivela picos altos sem abafar diálogos baixos (`1:1` a `12:1`). |
| ⚡ **Perfis Rápidos (1 Toque)** | *Padrão*, *Priorizar Voz*, *Modo Noturno*, *Cinema / Ação* e *Podcast / Fala*. |
| 🔁 **Bypass Instantâneo (A/B)** | Compare o áudio original com o áudio processado com um único clique. |
| 📊 **Visualizador em Tempo Real** | Gráfico `<canvas>` exibindo a energia ao vivo de **Voz (Mid)** vs **Efeitos/Música (Side)**. |
| 🎬 **3 Fontes na Web** | *Cena Demo Interativa* (sintetizador integrado), *Capturar Aba/Streaming* e *Arquivo Local*. |

---

## 🧠 Arquitetura DSP & Multi-Dispositivo

```mermaid
flowchart LR
  SRC["Streaming / Vídeo / Aba"] -->|"Estéreo L + R"| MS["Matriz Mid-Side"]
  MS -->|"Mid: (L + R) * 0.5"| VOZ["High-Pass 80Hz + Clareza 3kHz + Ganho Voz"]
  MS -->|"Side: (L - R) * 0.5"| SFX["Ganho Música & Efeitos"]
  VOZ --> COMP["Compressor Dinâmico (Modo Noturno)"]
  SFX --> COMP
  COMP --> OUT["Saída: TV / Soundbar / Fone (< 20 ms)"]
  PWA["Celular / Tablet / PC (PWA)"] <-->|"WebSocket JSON (8765)"| COMP
```

---

## 🚀 Como Usar em 30 Segundos

### 1️⃣ Rodar o Servidor Universal (Node.js)
```powershell
cd receiver-node
node server.js
```
Abra no navegador:
- **No computador:** `http://localhost:8080`
- **No celular, tablet ou TV (mesmo Wi-Fi):** use o endereço LAN exibido no terminal (ex.: `http://192.168.15.4:8080`).

---

<details>
<summary><b>📺 Usar diretamente na Netflix, YouTube, Prime Video (Extensão Chrome/Edge)</b></summary>

1. Abra `chrome://extensions` (ou `edge://extensions`).
2. Ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta `browser-extension/`.
4. Abra qualquer vídeo ou streaming e clique no ícone do **VoxControl** na barra do navegador.

</details>

<details>
<summary><b>💻 Receptor Desktop System-Wide (Python)</b></summary>

Para processar todo o áudio do sistema operacional via dispositivo virtual:
```bash
cd receiver-desktop
pip install -r requirements.txt
python server.py
```

</details>

<details>
<summary><b>📺 Receptor Android TV / Google TV / Fire Stick (Kotlin)</b></summary>

A pasta `receiver-android-tv/` contém o serviço nativo utilizando a API `DynamicsProcessing` do Android (`audioSession = 0`) com descoberta automática via mDNS (`NsdManager`).

</details>

---

## 👤 Autor

Desenvolvido por **[Frank Hepfener Fernandes](https://github.com/hfkyxg)**.
