const venom = require("venom-bot");
const puppeteer = require("puppeteer");
require("dotenv").config();
const ResponseTime = require("./models/ResponseTime");
const ChatLog = require("./models/ChatLog");
const BroadcastStatus = require("./models/BroadcastStatus");
const AssignedChats = require("./models/AssignedChats");
const ClosedChat = require("./models/ClosedChats");
const path = require("path");
const fs = require("fs");
const Template = require("./models/Template");
const OfficeHour = require("./models/OfficeHours");
const AutoResponderLog = require("./models/AutoResponderLog");
const ChatLogChangeStatus = require("./models/ChatLogChangeStatus");
const ChatLogQuotation = require("./models/ChatLogQuotation");
let client;
const messageTimes = {}; // Simpan waktu pesan pertama kali diterima
const activeChats = {}; // Menyimpan status percakapan aktif
const admins = ["admin1@c.us", "admin2@c.us"];

const SERVER_URL = "http://localhost:3001";

let qrCodeData = null; // Menyimpan QR Code terbaru
let sessionStatus = "DISCONNECTED"; // Menyimpan status session
let isInitializing = false;
let hasStateChangeListener = false;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5; // Atur sesuai kebutuhan

async function initializeWhatsApp(io) {
  if (isInitializing) {
    console.log("⏳ Already initializing WhatsApp, skipping...");
    return;
  }
  isInitializing = true;

  try {
    if (client) {
      await destroyWhatsAppSession();
      await new Promise((res) => setTimeout(res, 2000));
    }

    qrCodeData = null;
    sessionStatus = "CONNECTING";
    reconnectAttempts = 0;
    io.emit("status", { status: "CONNECTING" });

    client = await venom.create(
      "session-default", // cukup pakai nama fixed
      (base64Qrimg) => {
        qrCodeData = base64Qrimg;
        sessionStatus = "WAIT_FOR_LOGIN";
        io.emit("qrCode", { qr: base64Qrimg });
        io.emit("status", { status: sessionStatus });
      },
      (statusSession) => {
        console.log("📌 Session Status:", statusSession);
        sessionStatus = statusSession;
        io.emit("status", { status: statusSession });
      },
      {
        multidevice: true,
        disableWelcome: true,
        logQR: false,
        headless: "new",
        browserPath: puppeteer.executablePath(),
        browserArgs: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
        ],
      }
    );

    handleMessages(client, io);

    if (!hasStateChangeListener) {
      client.onStateChange(async (state) => {
        if (["DISCONNECTED", "CONFLICT"].includes(state)) {
          if (sessionStatus !== "CONNECTING") {
            await attemptReconnect(io);
          }
        }
      });
      hasStateChangeListener = true;
    }
  } catch (err) {
    sessionStatus = "ERROR";
    io.emit("status", {
      status: "ERROR",
      message: err.message,
    });
    await attemptReconnect(io);
  } finally {
    isInitializing = false;
  }
}

async function attemptReconnect(io) {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.log("❌ Max reconnect attempts reached, stopping...");
    io.emit("status", {
      status: "FAILED",
      message: "Max reconnect attempts reached",
    });
    return;
  }

  reconnectAttempts++;
  console.log(`🔄 Reconnecting... Attempt ${reconnectAttempts}`);

  // Delay agar tidak spam reconnect
  await new Promise((res) => setTimeout(res, 5000));

  // Cegah double reconnect saat proses initializing
  if (!isInitializing) {
    await initializeWhatsApp(io);
  }
}

async function assignAdmin(chatId, admin, userName) {
  let assignedChat = await AssignedChats.create({
    chatId,
    user: admin,
    userName: userName,
    active: true,
  });
  activeChats[chatId] = true;
  console.log(`Chat dari ${chatId} diambil oleh ${admin}`);

  // console.log(assignedChat);

  // if (!assignedChat) {
  //   assignedChat = await AssignedChats.create({
  //     chatId,
  //     user: admin,
  //     active: true,
  //   });
  //   activeChats[chatId] = true;
  //   console.log(`Chat dari ${chatId} diambil oleh ${admin}`);
  // }
  return assignedChat.user;
}

async function getAssignedAdmin(chatId) {
  // update semua pesan unread jadi read
  const result = await ChatLog.updateMany(
    { chatId, isRead: false },
    { $set: { isRead: true } }
  );

  console.log(result, "result");

  // cari siapa admin yang assigned
  const assignedChat = await AssignedChats.findOne({ chatId });
  return assignedChat ? assignedChat.user : null;
}

async function getAssignedAdmins(chatId) {
  const assignedChat = await AssignedChats.findOne({ chatId });
  return assignedChat ? assignedChat : null;
}

async function endChat(chatId, admin, userName) {
  const assignedChat = await AssignedChats.findOne({
    chatId,
    user: admin,
    userName: userName,
  });
  if (assignedChat) {
    assignedChat.active = false;
    await assignedChat.save();
    activeChats[chatId] = false;

    // Hitung rata-rata response time dari chatId ini
    const responseTimes = await ResponseTime.find({
      user: admin,
      chatId,
      userName,
    });

    if (responseTimes.length > 0) {
      const totalTime = responseTimes.reduce(
        (sum, chat) => sum + chat.responseTime,
        0
      );
      const avgResponseTime = totalTime / responseTimes.length;

      // Simpan percakapan yang ditutup ke ClosedChats
      await ClosedChat.create({
        chatId,
        admin,
        userName,
        closedAt: new Date(),
        avgResponseTime,
      });
    }

    console.log(`Percakapan dengan ${chatId} telah diakhiri oleh ${admin}`);
  }
}
const lastAutoResponses = {};
function handleMessages(cli, io) {
  // Listener pesan masuk
  cli.onAnyMessage(async (message) => {
    const sender = message.sender?.id || message.from;
    const now = Date.now();
    if (message.broadcast || message.isForwarded) return;

    if (!message.fromMe) {
      let savedMessage = message.body || "";
      let messageType = "text";

      // Media handling
      if (message.isMedia || message.mimetype) {
        const buffer = await cli.decryptFile(message);
        const fileName = `${Date.now()}_${message.chatId}.jpg`;
        const filePath = path.join(__dirname, "uploads", fileName);
        fs.writeFileSync(filePath, buffer);

        const imageUrl = `${SERVER_URL}/uploads/${fileName}`;
        savedMessage = imageUrl;
        messageType = "image";
      }

      const existingChat = await ChatLog.findOne({
        chatId: message.chatId,
        sender: message.sender?.pushname || sender,
        message: savedMessage,
        timestamp: { $gte: new Date(now - 5000) },
      });

      if (!existingChat) {
        await ChatLog.create({
          chatId: message.chatId,
          sender: message.sender?.pushname || sender,
          message: savedMessage,
          timestamp: new Date(now),
          fromMe: false,
          type: messageType,
          isRead: false, // default unread
        });

        io.emit("receiveMessage", {
          chatId: message.chatId,
          sender: message.sender?.pushname || sender,
          message: savedMessage,
          timestamp: new Date(now),
          fromMe: false,
          type: messageType,
          isRead: false,
        });

        console.log(`[LOG SAVED] ${sender}: ${savedMessage}`);
      }
    }
  });

  // 🔔 Listener update status (ack)
  cli.onAck(async (ack) => {
    try {
      console.log("onAck:", ack);
      if (ack.ack === 3) {
        // read (centang biru)
        await ChatLog.updateMany(
          { chatId: ack.to, isRead: false },
          { $set: { isRead: true } }
        );
        io.emit("messagesRead", { chatId: ack.to });
        console.log(`✅ Updated messages as read for chatId: ${ack.to}`);
      }
    } catch (err) {
      console.error("❌ Error updating isRead:", err.message);
    }
  });

  // 🕒 Interval sync unread (fallback)
  handleUnreadSync(cli);
}

let isSyncing = false; // 🔒 lock agar tidak overlap

function handleUnreadSync(cli) {
  setInterval(async () => {
    if (isSyncing) {
      console.log(
        "⚠️ [SYNC] Masih ada proses sync berjalan, skip cycle ini..."
      );
      return;
    }

    isSyncing = true;
    try {
      console.log("🔍 [SYNC] Mulai cek unread messages...");
      const unreadMessages = await cli.getUnreadMessages(false, false, true);

      if (!unreadMessages || unreadMessages.length === 0) {
        console.log("⚠️ [SYNC] Tidak ada unread messages dari WhatsApp.");
        return;
      }

      console.log(`📥 [SYNC] Total unread: ${unreadMessages.length}`);

      // Ambil unique chatId saja
      const uniqueChatIds = [
        ...new Set(
          unreadMessages.map(
            (msg) => msg.chatId?._serialized || msg.chatId || msg.from
          )
        ),
      ].filter(Boolean);


      // Proses batch misalnya per 10 chatId
      const batchSize = 10;
      for (let i = 0; i < uniqueChatIds.length; i += batchSize) {
        const batch = uniqueChatIds.slice(i, i + batchSize);

        console.log(`➡️ [SYNC] Proses batch ${i / batchSize + 1}:`, batch);

        const result = await ChatLog.updateMany(
          { chatId: { $in: batch }, isRead: false },
          { $set: { isRead: true } }
        );

        console.log(
          `✅ [SYNC] Batch ${i / batchSize + 1} selesai: ${
            result.modifiedCount
          } pesan diupdate`
        );
      }
    } catch (err) {
      console.error("❌ [SYNC ERROR]:", err.message);
    } finally {
      isSyncing = false; // 🔓 buka lock
    }
  }, 60000); // cek tiap 1 menit
}

const sendMessage = async (chatId, message, adminRole, userName) => {
  if (!client) throw new Error("WhatsApp client not initialized.");

  const assignedAdmin = await getAssignedAdmin(chatId);
  const now = Date.now();

  if (adminRole !== "Admin HO" && adminRole !== "Owner Vendor") {
    if (!assignedAdmin || assignedAdmin !== adminRole) {
      console.log(
        `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
      );
      throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
    }
  }

  // Ambil waktu pesan terakhir diterima
  const lastMessage = await ChatLog.findOne({ chatId })
    .sort({ timestamp: -1 }) // Urutkan dari terbaru
    .lean();

  if (lastMessage) {
    const receivedAt = new Date(lastMessage.timestamp).getTime();
    const responseTime = now - receivedAt;

    await ResponseTime.create({
      user: adminRole,
      userName: userName,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });

    console.log(`[SUCCESS] ResponseTime saved for ${adminRole}`);
  }

  // Simpan pesan admin ke database
  await ChatLog.create({
    chatId: chatId,
    sender: adminRole,
    userName: userName,
    message: message,
    timestamp: new Date(now),
    fromMe: true,
  });

  return client.sendText(chatId, message);
};

const sendMessageChangeStatus = async (chatId, message, adminRole) => {
  if (!client) throw new Error("WhatsApp client not initialized.");
  const assignedAdmin = await getAssignedAdmins(chatId);
  const now = Date.now();
  if (adminRole !== "Admin HO") {
    // console.log(adminRole);
    if (adminRole !== "Owner Vendor") {
      if (!assignedAdmin.user || assignedAdmin.user !== adminRole) {
        console.log(
          `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
        );
        throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
      }
    }
  }

  const receivedAt = messageTimes[chatId];

  if (receivedAt) {
    const responseTime = now - receivedAt;
    await ResponseTime.create({
      user:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole,
      userName:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.userName
          : adminRole,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });
    console.log(
      `[SUCCESS] ResponseTime saved for ${
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin
          : adminRole
      }`
    );
    delete messageTimes[chatId];
  }
  await ChatLog.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
    fromMe: true,
  });
  await ChatLogChangeStatus.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin
        : adminRole,
    message: message,
    timestamp: new Date(now),
  });
  return client.sendText(chatId, message);
};

const sendMessageQuotation = async (chatId, message, adminRole) => {
  if (!client) throw new Error("WhatsApp client not initialized.");
  const assignedAdmin = await getAssignedAdmins(chatId);
  const now = Date.now();
  if (adminRole !== "Admin HO") {
    // console.log(adminRole);
    if (adminRole !== "Owner Vendor") {
      if (!assignedAdmin.user || assignedAdmin.user !== adminRole) {
        console.log(
          `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
        );
        throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
      }
    }
  }

  const receivedAt = messageTimes[chatId];

  if (receivedAt) {
    const responseTime = now - receivedAt;
    await ResponseTime.create({
      user:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole,
      userName:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.userName
          : adminRole,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });
    console.log(
      `[SUCCESS] ResponseTime saved for ${
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole
      }`
    );
    delete messageTimes[chatId];
  }
  await ChatLog.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
    fromMe: true,
  });
  await ChatLogQuotation.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
  });
  return client.sendText(chatId, message);
};
const sendImage = async (chatId, imagePath, caption, adminRole, userName) => {
  if (!client) throw new Error("WhatsApp client not initialized.");

  const assignedAdmin = await getAssignedAdmin(chatId);
  const now = Date.now();

  if (adminRole !== "Admin HO" && adminRole !== "Owner Vendor") {
    if (!assignedAdmin || assignedAdmin !== adminRole) {
      console.log(
        `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
      );
      throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
    }
  }

  // Ambil waktu pesan terakhir diterima
  const lastMessage = await ChatLog.findOne({ chatId })
    .sort({ timestamp: -1 }) // Urutkan dari terbaru
    .lean();

  if (lastMessage) {
    const receivedAt = new Date(lastMessage.timestamp).getTime();
    const responseTime = now - receivedAt;

    await ResponseTime.create({
      user: adminRole,
      userName: userName,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });

    console.log(`[SUCCESS] ResponseTime saved for ${adminRole}`);
  }

  // Simpan pesan gambar ke database
  await ChatLog.create({
    chatId: chatId,
    sender: adminRole,
    userName: userName,
    message: caption || "[IMAGE]",
    imagePath: imagePath,
    timestamp: new Date(now),
    fromMe: true,
  });

  return client.sendImage(chatId, imagePath, "image.jpg", caption);
};
const broadcastMessage = async (numbers, message) => {
  if (!message || !message.text)
    throw new Error("It is necessary to write a text!");
  for (const number of numbers) {
    try {
      const recipient = number.includes("@c.us") ? number : `${number}@c.us`;
      await client.sendText(recipient, message);
      await BroadcastStatus.create({
        number,
        message: message.text,
        status: "Sent",
        timestamp: new Date(),
      });
    } catch (error) {
      await BroadcastStatus.create({
        number,
        message: message.text,
        status: "Failed",
        timestamp: new Date(),
      });
      console.error(`Failed to send message to ${number}:`, error);
    }
  }
};
async function getQRCode() {
  if (qrCodeData) {
    return qrCodeData;
  } else {
    throw new Error("QR Code belum tersedia. Coba lagi nanti.");
  }
}
const sendMessageChangeStatusImage = async (
  chatId,
  message,
  adminRole,
  imagePath
) => {
  if (!client) throw new Error("WhatsApp client not initialized.");
  const assignedAdmin = await getAssignedAdmins(chatId);
  const now = Date.now();
  if (adminRole !== "Admin HO") {
    // console.log(adminRole);
    if (adminRole !== "Owner Vendor") {
      if (!assignedAdmin.user || assignedAdmin.user !== adminRole) {
        console.log(
          `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
        );
        throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
      }
    }
  }

  const receivedAt = messageTimes[chatId];

  if (receivedAt) {
    const responseTime = now - receivedAt;
    await ResponseTime.create({
      user:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole,
      userName:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.userName
          : adminRole,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });
    console.log(
      `[SUCCESS] ResponseTime saved for ${
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin
          : adminRole
      }`
    );
    delete messageTimes[chatId];
  }
  await ChatLog.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
    fromMe: true,
  });
  await ChatLogChangeStatus.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
  });
  return client.sendImage(chatId, imagePath, "image.jpg", message);
};

const sendMessageQuotationImage = async (
  chatId,
  message,
  adminRole,
  imagePath
) => {
  if (!client) throw new Error("WhatsApp client not initialized.");
  const assignedAdmin = await getAssignedAdmins(chatId);
  const now = Date.now();
  if (adminRole !== "Admin HO") {
    // console.log(adminRole);
    if (adminRole !== "Owner Vendor") {
      if (!assignedAdmin.user || assignedAdmin.user !== adminRole) {
        console.log(
          `Admin ${adminRole} tidak memiliki izin untuk membalas chat ini.`
        );
        throw new Error("Anda tidak memiliki izin untuk membalas chat ini.");
      }
    }
  }

  const receivedAt = messageTimes[chatId];

  if (receivedAt) {
    const responseTime = now - receivedAt;
    await ResponseTime.create({
      user:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole,
      userName:
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.userName
          : adminRole,
      chatId: chatId,
      receivedAt: new Date(receivedAt),
      respondedAt: new Date(now),
      responseTime,
    });
    console.log(
      `[SUCCESS] ResponseTime saved for ${
        adminRole === "Admin HO" || adminRole === "Owner Vendor"
          ? assignedAdmin.user
          : adminRole
      }`
    );
    delete messageTimes[chatId];
  }
  await ChatLog.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
    fromMe: true,
  });
  await ChatLogQuotation.create({
    chatId: chatId,
    sender:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.user
        : adminRole,
    userName:
      adminRole === "Admin HO" || adminRole === "Owner Vendor"
        ? assignedAdmin.userName
        : adminRole,
    message: message,
    timestamp: new Date(now),
  });
  return client.sendImage(chatId, imagePath, "image.jpg", message);
};
// Fungsi untuk mengambil status session WhatsApp
async function getSessionStatus() {
  return sessionStatus;
}

const destroyWhatsAppSession = async () => {
  try {
    console.log("Destroying WhatsApp session...");

    if (client) {
      try {
        // Venom tidak punya removeAllListeners(), jadi cukup reset flag
        hasStateChangeListener = false;

        // Coba logout
        await client.logout();
        console.log("WhatsApp client logged out");
      } catch (logoutError) {
        console.log("Logout failed, forcing close:", logoutError.message);
      }

      try {
        // Tutup client
        await client.close();
        console.log("WhatsApp client closed");
      } catch (closeError) {
        console.log("Close failed:", closeError.message);
      }
    }

    // ✅ Always cleanup session folder
    deleteSessionFolder("session-name");

    // ✅ Reset variabel global
    client = null;
    qrCodeData = null;
    sessionStatus = "DISCONNECTED";

    console.log("WhatsApp session destroyed successfully");
    return true;
  } catch (error) {
    console.error("Error destroying WhatsApp session:", error);

    // ✅ Force cleanup even on error
    deleteSessionFolder("session-name");
    client = null;
    qrCodeData = null;
    sessionStatus = "DISCONNECTED";
    hasStateChangeListener = false;

    return false;
  }
};

const deleteSessionFolder = (sessionName) => {
  try {
    const sessionPath = path.join(__dirname, "tokens", sessionName);
    if (fs.existsSync(sessionPath)) {
      fs.rmSync(sessionPath, { recursive: true, force: true });
      console.log(`Session folder ${sessionName} deleted successfully`);
    }
  } catch (error) {
    console.error("Error deleting session folder:", error);
  }
};

module.exports = {
  initializeWhatsApp,
  sendMessage,
  broadcastMessage,
  assignAdmin,
  getAssignedAdmin,
  endChat,
  sendImage,
  sendMessageQuotation,
  sendMessageChangeStatus,
  getQRCode,
  getSessionStatus,
  sendMessageChangeStatusImage,
  sendMessageQuotationImage,
  destroyWhatsAppSession,
  getClient: () => client,
  getQrCodeData: () => qrCodeData,
  setQrCodeData: (data) => (qrCodeData = data),
  setSessionStatus: (status) => (sessionStatus = status),
  setClient: (newClient) => (client = newClient),
};
