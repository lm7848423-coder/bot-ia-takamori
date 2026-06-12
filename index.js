require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  AttachmentBuilder,
} = require("discord.js");

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  EndBehaviorType,
} = require("@discordjs/voice");

const Groq = require("groq-sdk");
const { QuickDB } = require("quick.db");
const cheerio = require("cheerio");
const { EdgeTTS } = require("node-edge-tts");
const fs = require("fs");
const https = require("https");
const path = require("path");
const prism = require("prism-media");
const { WaveFile } = require("wavefile");
const FormData = require("form-data");
const ffmpegPath = require("ffmpeg-static");

process.env.FFMPEG_PATH = ffmpegPath;

console.log("======== BOT IA TAKAMORI VOZ COMPLETO ========");

const SITE_URL = "https://takamoristore.mginex.site";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const db = new QuickDB();

const ticketsDesligados = new Set();
const conexoesVoz = new Map();
const playersVoz = new Map();
const ouvindoGuilds = new Map();
const canaisLiberados = new Set();
const modoGlobal = new Map();

client.once("ready", () => {
  modoGlobal.set("global", false);
});
client.once("ready", () => {
  console.log(`✅ Bot IA online como ${client.user.tag}`);
});

function ehCanalDeTicket(message) {
  const nomeCanal = message.channel.name?.toLowerCase() || "";

  return (
    nomeCanal.includes("ticket") ||
    nomeCanal.includes("suporte") ||
    nomeCanal.includes("atendimento") ||
    nomeCanal.includes("compra") ||
    nomeCanal.includes("pedido")
  );
}

function limparTexto(texto) {
  return String(texto || "")
    .replace(/\s+/g, " ")
    .replace(/Adicionar ao carrinho/gi, "")
    .replace(/Comprar agora/gi, "")
    .trim();
}

function normalizarTexto(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function detectarTermoBusca(pergunta) {
  const texto = normalizarTexto(pergunta);

  const palavras = [
    "netflix",
    "prime",
    "prime video",
    "amazon prime",
    "spotify",
    "disney",
    "disney plus",
    "capcut",
    "youtube",
    "youtube premium",
    "crunchyroll",
    "nitro",
    "discord nitro",
    "steam",
    "chatgpt",
    "chat gpt",
    "canva",
    "hbo",
    "max",
    "globoplay",
    "paramount",
    "deezer",
    "robux",
    "roblox",
  ];

  for (const palavra of palavras) {
    if (texto.includes(normalizarTexto(palavra))) return palavra;
  }

  return pergunta;
}

function detectarAssuntoLoja(texto) {
  const t = normalizarTexto(texto);

  const palavrasLoja = [
    "comprar",
    "preco",
    "valor",
    "produto",
    "estoque",
    "entrega",
    "pagamento",
    "pix",
    "site",
    "loja",
    "netflix",
    "prime",
    "spotify",
    "disney",
    "capcut",
    "nitro",
    "steam",
    "canva",
    "youtube",
    "crunchyroll",
  ];

  return palavrasLoja.some((p) => t.includes(p));
}

async function pesquisarProdutoNoSite(pergunta) {
  const termo = detectarTermoBusca(pergunta);
  const busca = encodeURIComponent(termo);
  const url = `${SITE_URL}/search?title=${busca}&page=1&limit=1000&type=SEARCH`;

  try {
    const resposta = await fetch(url);

    if (!resposta.ok) {
      return `Erro ao consultar o site. Status: ${resposta.status}`;
    }

    const html = await resposta.text();
    const $ = cheerio.load(html);

    $("script, style, svg").remove();

    const texto = limparTexto($.text());

    if (!texto || texto.length < 20) {
      return `Nenhum produto encontrado no site para a busca: ${termo}`;
    }

    return `
Busca feita no site: ${termo}
Link da loja: ${SITE_URL}
Resultado encontrado:
${texto.slice(0, 3000)}
`;
  } catch (error) {
    console.error("Erro ao pesquisar no site:", error);
    return "Erro ao consultar os produtos no site.";
  }
}
async function gerarRespostaIA(pergunta, historico = [], modo = "normal") {
  const assuntoLoja = detectarAssuntoLoja(pergunta);
  const resultadoSite = assuntoLoja
    ? await pesquisarProdutoNoSite(pergunta)
    : "Assunto não parece ser sobre loja.";

  const personalidade =
    modo === "brincadeira"
      ? `
Você está no MODO BRINCADEIRA.
- Fale como amigo, com gírias e resenha.
- Pode brincar, zoar de leve e entrar na conversa.
- Não seja formal.
- Não humilhe, não ofenda pesado e não exponha dados pessoais.
- Se perguntarem quem é seu dono, diga que é o Sato.
`
      : modo === "loja"
      ? `
Você está no MODO LOJA.
- Foque em atendimento da TAKAMORI STORE.
- Seja direto, leve e com gírias moderadas.
- Se perguntarem quem é seu dono, diga que é o Sato.
`
      : `
Você está no MODO NORMAL.
- Se o assunto for loja, produto, compra, preço, pagamento ou entrega, responda como atendente da TAKAMORI STORE.
- Se for resenha, conversa ou brincadeira, pode conversar de boa, com gírias e zoeira leve.
- Não seja robô.
- Se perguntarem quem é seu dono, diga que é o Sato.
`;

  const resposta = await groq.chat.completions.create({
    model: "llama-3.1-8b-instant",
    messages: [
      {
        role: "system",
        content: `
Você é a IA da TAKAMORI STORE no Discord.

${personalidade}

Regras:
- Responda em português do Brasil.
- Fale com gírias tipo: "mano", "suave", "fechou", "boa", "pô", "tranquilo", "bora".
- Responda curto, natural e sem textão.
- Não fale que você é ChatGPT, Groq ou modelo de IA.
- Não peça senha, token, código de verificação ou dados sensíveis.
- Não prometa entrega se o pagamento não foi confirmado.
- Se for assunto da loja, use os dados reais do site.
- Não invente produtos, preços ou estoque.

Informações fixas:
- Loja: TAKAMORI STORE.
- Dono: Sato.
- Site: ${SITE_URL}

DADOS DO SITE:
${resultadoSite}
        `,
      },
      ...historico,
      {
        role: "user",
        content: pergunta,
      },
    ],
    temperature: modo === "brincadeira" ? 0.95 : 0.75,
    max_tokens: 350,
  });

  return resposta.choices[0].message.content;
}

function baixarArquivo(url, caminho) {
  return new Promise((resolve, reject) => {
    const arquivo = fs.createWriteStream(caminho);

    https
      .get(url, (res) => {
        res.pipe(arquivo);

        arquivo.on("finish", () => {
          arquivo.close(resolve);
        });
      })
      .on("error", (err) => {
        fs.unlink(caminho, () => {});
        reject(err);
      });
  });
}

async function criarAudio(texto) {
  const textoLimpo = String(texto || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[^\w\sÀ-ÿ,.!?]/g, "")
    .slice(0, 500);

  const caminho = `./audio-${Date.now()}.mp3`;

  const tts = new EdgeTTS({
    voice: "pt-BR-FranciscaNeural",
    outputFormat: "audio-24khz-48kbitrate-mono-mp3",
  });

  await tts.ttsPromise(textoLimpo, caminho);

  return caminho;
}

async function falarNaCall(message, texto) {
  const canalVoz = message.member.voice.channel;

  if (!canalVoz) {
    return message.reply("❌ Você precisa estar em uma call para eu entrar e falar.");
  }

  let connection = conexoesVoz.get(message.guild.id);

  if (!connection) {
    connection = joinVoiceChannel({
      channelId: canalVoz.id,
      guildId: message.guild.id,
      adapterCreator: message.guild.voiceAdapterCreator,
      selfDeaf: false,
    });

    conexoesVoz.set(message.guild.id, connection);

    await entersState(connection, VoiceConnectionStatus.Ready, 30_000);
  }

  const caminhoAudio = await criarAudio(texto);

  const player = createAudioPlayer();
  const resource = createAudioResource(caminhoAudio);

  playersVoz.set(message.guild.id, player);

  connection.subscribe(player);
  player.play(resource);

  player.on(AudioPlayerStatus.Idle, () => {
    fs.unlink(caminhoAudio, () => {});
  });
}
function pcmParaWavBuffer(pcmBuffer) {
  const wav = new WaveFile();

  wav.fromScratch(1, 48000, "16", Array.from(new Int16Array(pcmBuffer.buffer)));

  wav.toSampleRate(16000);

  return Buffer.from(wav.toBuffer());
}

async function transcreverAudioGroq(caminhoArquivo) {
  const stats = fs.statSync(caminhoArquivo);

  if (!stats.size || stats.size < 1000) {
    throw new Error("Arquivo de áudio muito pequeno ou vazio.");
  }

  const transcricao = await groq.audio.transcriptions.create({
    file: fs.createReadStream(caminhoArquivo),
    model: "whisper-large-v3-turbo",
    language: "pt",
    response_format: "json",
  });

  return transcricao.text || "";
}

async function responderVozAutomatico(message, textoFalado, userId) {
  const modoIA = (await db.get(`modo_${message.channel.id}`)) || "normal";
  const chaveHistorico = `historico_voz_${message.guild.id}`;

  let historico = (await db.get(chaveHistorico)) || [];

  historico.push({
    role: "user",
    content: `Usuário ${userId} falou na call: ${textoFalado}`,
  });

  historico = historico.slice(-10);

  const respostaIA = await gerarRespostaIA(textoFalado, historico, modoIA);

  historico.push({
    role: "assistant",
    content: respostaIA,
  });

  historico = historico.slice(-10);

  await db.set(chaveHistorico, historico);

  await message.channel.send(`🎧 Ouvi: **${textoFalado}**\n🤖 ${respostaIA}`);

  await falarNaCall(message, respostaIA);
}

async function processarAudioUsuario(message, userId, audioStream) {
  const nomeBase = `voz-${message.guild.id}-${userId}-${Date.now()}`;
  const caminhoPcm = path.join(__dirname, `${nomeBase}.pcm`);
  const caminhoWav = path.join(__dirname, `${nomeBase}.wav`);

  const opusDecoder = new prism.opus.Decoder({
    frameSize: 960,
    channels: 1,
    rate: 48000,
  });

  const chunks = [];

  audioStream
    .pipe(opusDecoder)
    .on("data", (chunk) => {
      chunks.push(chunk);
    })
    .on("end", async () => {
      try {
        const pcmBuffer = Buffer.concat(chunks);

        if (pcmBuffer.length < 48000) return;

        fs.writeFileSync(caminhoPcm, pcmBuffer);

        const wavBuffer = pcmParaWavBuffer(pcmBuffer);
        fs.writeFileSync(caminhoWav, wavBuffer);

        const textoFalado = (await transcreverAudioGroq(caminhoWav)).trim();

        fs.unlink(caminhoPcm, () => {});
        fs.unlink(caminhoWav, () => {});

        if (!textoFalado || textoFalado.length < 3) return;

        const ignorar = [
          "obrigado por assistir",
          "legendas pela comunidade",
          "inscreva-se",
          "tchau",
        ];

        if (ignorar.some((x) => normalizarTexto(textoFalado).includes(normalizarTexto(x)))) {
          return;
        }

        await responderVozAutomatico(message, textoFalado, userId);
      } catch (error) {
        console.error("Erro ao processar voz:", error);
        fs.unlink(caminhoPcm, () => {});
        fs.unlink(caminhoWav, () => {});
      }
    });
}

async function ativarOuvirCall(message) {
  const connection = conexoesVoz.get(message.guild.id);

  if (!connection) {
    return message.reply("❌ Primeiro use `!ia entrar` para eu entrar na call.");
  }

  if (ouvindoGuilds.get(message.guild.id)) {
    return message.reply("👂 Eu já estou ouvindo essa call, mano.");
  }

  ouvindoGuilds.set(message.guild.id, true);

  const receiver = connection.receiver;

  receiver.speaking.on("start", (userId) => {
    if (!ouvindoGuilds.get(message.guild.id)) return;
    if (userId === client.user.id) return;

    const audioStream = receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 1200,
      },
    });

    processarAudioUsuario(message, userId, audioStream);
  });

  return message.reply("👂 Modo ouvir ativado. Agora posso escutar a call e responder por voz.");
}

async function desativarOuvirCall(message) {
  ouvindoGuilds.set(message.guild.id, false);
  return message.reply("🔇 Parei de ouvir a call.");
}
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  const conteudo = message.content.trim();
  const conteudoLower = conteudo.toLowerCase();

  if (conteudoLower === "!ia off") {
    ticketsDesligados.add(message.channel.id);
    return message.reply("✅ IA desligada neste ticket. Agora o atendimento fica com o suporte humano.");
  }
if (conteudoLower === "!ia global on") {
  modoGlobal.set("global", true);

  return message.reply(
    "🌎 Modo global ativado. Agora posso conversar em qualquer canal."
  );
}

if (conteudoLower === "!ia global off") {
  modoGlobal.set("global", false);

  return message.reply(
    "🔒 Modo global desativado."
  );
}

if (conteudoLower === "!ia global off") {
  modoGlobal.set(message.guild.id, false);

  return message.reply(
    "🔒 Modo global desativado."
  );
}

if (conteudoLower.startsWith("!ia liberar")) {
  const canal = message.mentions.channels.first();

  if (!canal) {
    return message.reply(
      "Use assim: `!ia liberar #canal`"
    );
  }

  canaisLiberados.add(canal.id);

  return message.reply(
    `✅ Canal ${canal} liberado para a IA.`
  );
}

if (conteudoLower.startsWith("!ia bloquear")) {
  const canal = message.mentions.channels.first();

  if (!canal) {
    return message.reply(
      "Use assim: `!ia bloquear #canal`"
    );
  }

  canaisLiberados.delete(canal.id);

  return message.reply(
    `🔒 Canal ${canal} removido da lista da IA.`
  );
}
  if (conteudoLower === "!ia on") {
    ticketsDesligados.delete(message.channel.id);
    return message.reply("✅ IA ativada novamente neste ticket.");
  }

  if (conteudoLower === "!ia limpar") {
    await db.delete(`historico_${message.channel.id}`);
    await db.delete(`historico_voz_${message.guild.id}`);
    return message.reply("✅ Memória deste ticket e da voz foram apagadas.");
  }

  if (conteudoLower === "!ia modo") {
    const modoAtual = (await db.get(`modo_${message.channel.id}`)) || "normal";
    return message.reply(`🤖 Modo atual da IA neste canal: **${modoAtual}**`);
  }

  if (conteudoLower === "!ia modo loja") {
    await db.set(`modo_${message.channel.id}`, "loja");
    return message.reply("✅ Modo loja ativado. Vou focar na Takamori Store.");
  }

  if (conteudoLower === "!ia modo brincadeira") {
    await db.set(`modo_${message.channel.id}`, "brincadeira");
    return message.reply("😂 Modo brincadeira ativado. Agora é resenha, mano.");
  }

  if (conteudoLower === "!ia modo normal") {
    await db.set(`modo_${message.channel.id}`, "normal");
    return message.reply("✅ Modo normal ativado. Loja quando for loja, resenha quando for resenha.");
  }

  if (conteudoLower === "!ia entrar") {
    const canalVoz = message.member.voice.channel;

    if (!canalVoz) {
      return message.reply("❌ Entra em uma call primeiro, mano.");
    }

    try {
      const connection = joinVoiceChannel({
        channelId: canalVoz.id,
        guildId: message.guild.id,
        adapterCreator: message.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
      });

      conexoesVoz.set(message.guild.id, connection);

      await entersState(connection, VoiceConnectionStatus.Ready, 30_000);

      return message.reply("✅ Entrei na call, suave.");
    } catch (error) {
      console.error(error);
      return message.reply("❌ Não consegui entrar na call.");
    }
  }

  if (conteudoLower === "!ia sair") {
    const connection = conexoesVoz.get(message.guild.id);

    if (!connection) {
      return message.reply("❌ Eu não estou em nenhuma call.");
    }

    ouvindoGuilds.set(message.guild.id, false);
    connection.destroy();
    conexoesVoz.delete(message.guild.id);
    playersVoz.delete(message.guild.id);

    return message.reply("✅ Saí da call.");
  }

  if (conteudoLower === "!ia ouvir") {
    return ativarOuvirCall(message);
  }

  if (conteudoLower === "!ia pararouvir") {
    return desativarOuvirCall(message);
  }

  if (conteudoLower.startsWith("!ia falar")) {
    const textoPedido = conteudo.replace("!ia falar", "").trim();

    if (!textoPedido) {
      return message.reply("Use assim: `!ia falar sua mensagem aqui`");
    }

    await message.channel.sendTyping();

    try {
      const modoIA = (await db.get(`modo_${message.channel.id}`)) || "normal";

      const textoGerado = await gerarRespostaIA(
        `Transforme isso em uma fala curta e natural para voz: ${textoPedido}`,
        [],
        modoIA
      );

      await falarNaCall(message, textoGerado);

      return message.reply("🎙️ Falei na call.");
    } catch (error) {
      console.error(error);
      return message.reply("❌ Erro ao falar na call.");
    }
  }

  if (conteudoLower.startsWith("!ia audio")) {
    const textoPedido = conteudo.replace("!ia audio", "").trim();

    if (!textoPedido) {
      return message.reply("Use assim: `!ia audio sua mensagem aqui`");
    }

    await message.channel.sendTyping();

    try {
      const modoIA = (await db.get(`modo_${message.channel.id}`)) || "normal";

      const textoGerado = await gerarRespostaIA(
        `Transforme isso em uma fala curta e natural para áudio: ${textoPedido}`,
        [],
        modoIA
      );

      const caminhoAudio = await criarAudio(textoGerado);

      const arquivo = new AttachmentBuilder(caminhoAudio, {
        name: "audio-takamori.mp3",
      });

      await message.reply({
        content: "🔊 Áudio gerado:",
        files: [arquivo],
      });

      fs.unlink(caminhoAudio, () => {});
      return;
    } catch (error) {
      console.error(error);
      return message.reply("❌ Erro ao gerar o áudio.");
    }
  }
    if (conteudoLower.startsWith("!ia enviar")) {
    if (!message.member.permissions.has("Administrator")) {
      return message.reply("❌ Você não tem permissão para usar esse comando.");
    }

    const canal = message.mentions.channels.first();

    if (!canal) {
      return message.reply("Use assim: `!ia enviar #canal sua mensagem aqui`");
    }

    const textoPedido = conteudo
      .replace("!ia enviar", "")
      .replace(`<#${canal.id}>`, "")
      .trim();

    if (!textoPedido) {
      return message.reply("Escreva o que você quer que a IA envie.");
    }

    try {
      const modoIA = (await db.get(`modo_${message.channel.id}`)) || "normal";

      const textoGerado = await gerarRespostaIA(
        `Crie uma mensagem natural para enviar no canal da loja. Pedido do dono: ${textoPedido}`,
        [],
        modoIA
      );

      await canal.send(textoGerado);
      return message.reply("✅ Mensagem enviada pela IA.");
    } catch (error) {
      console.error(error);
      return message.reply("❌ Erro ao gerar ou enviar a mensagem.");
    }
  }
if (ticketsDesligados.has(message.channel.id)) return;

const globalAtivo = modoGlobal.get(message.guild.id) || false;

const canalPermitido =
  globalAtivo ||
  ehCanalDeTicket(message) ||
  canaisLiberados.has(message.channel.id);

if (!canalPermitido) return;

if (conteudo.startsWith("!")) return;

await message.channel.sendTyping();

try {
  const chaveHistorico = `historico_${message.channel.id}`;
  let historico = (await db.get(chaveHistorico)) || [];

    historico.push({
      role: "user",
      content: conteudo,
    });

    historico = historico.slice(-10);

    const modoIA = (await db.get(`modo_${message.channel.id}`)) || "normal";
    const texto = await gerarRespostaIA(conteudo, historico, modoIA);

    historico.push({
      role: "assistant",
      content: texto,
    });

    historico = historico.slice(-10);

    await db.set(chaveHistorico, historico);

    await message.reply(texto);
  } catch (error) {
    console.error(error);
    await message.reply("❌ Tive um erro ao consultar o site ou responder. Chame um atendente.");
  }
});

client.login(process.env.DISCORD_TOKEN);