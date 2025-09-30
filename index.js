const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const mongoose = require("./db");
const chatRoutes = require("./routes/chat");
const templateRoutes = require("./routes/templateRoutes");
const officeHoursRoutes = require("./routes/officeHoursRoutes");
const Chat = require("./models/Chat");
const ChatLog = require("./models/ChatLog");
const path = require("path");
const ClosedChat = require("./models/ClosedChats"); // Import model baru
const AssignedChats = require("./models/AssignedChats");
const multer = require("multer");
const {
  sendMessage,
  broadcastMessage,
  assignAdmin,
  getAssignedAdmin,
  endChat,
  initializeWhatsApp,
  sendImage,
  sendMessageQuotation,
  sendMessageChangeStatus,
  getQRCode,
  sendMessageChangeStatusImage,
  sendMessageQuotationImage,
  destroyWhatsAppSession,
  getClient,
  getQrCodeData,
  getSessionStatus,
  setQrCodeData,
  setSessionStatus,
  setClient,
} = require("./whatsappService");
const ChatLogChangeStatus = require("./models/ChatLogChangeStatus");
const ChatLogQuotation = require("./models/ChatLogQuotation");
const ResponseTime = require("./models/ResponseTime");

const app = express();
const server = http.createServer(app);
setTimeout(() => {
  const state = mongoose.connection.readyState;
  const states = {
    0: "disconnected",
    1: "connected",
    2: "connecting",
    3: "disconnecting",
  };

  console.log(`📊 MongoDB Status: ${states[state]}`);

  if (state !== 1) {
    console.log(
      "⚠️ Warning: MongoDB not connected! Some features may not work."
    );
    console.log(
      "💡 Try: net start MongoDB (Windows) or sudo systemctl start mongod (Linux)"
    );
  } else {
    console.log("✅ All systems ready!");
  }
}, 3000);

app.use(
  cors({
    origin: [
      "https://livechatapi.smartonline.id",
      "http://localhost:3000",
      "https://instalasi.mitra10.com",
      "https://instalasitraining.mitra10.com",
    ],
  })
);
app.use(express.json());
app.use("/chat", chatRoutes);
app.use("/templates", templateRoutes);
app.use("/office-hours", officeHoursRoutes);
app.use("/public", express.static(path.join(__dirname, "image")));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

const io = new Server(server, {
  cors: {
    origin: [
      "https://livechatapi.smartonline.id",
      "http://localhost:3000",
      "https://instalasi.mitra10.com",
      "https://instalasitraining.mitra10.com",
    ],
    methods: ["GET", "POST"],
  },
});
const liveChatIo = io.of("/live-chat");
liveChatIo.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("joinGroup", (groupId) => {
    socket.join(groupId);
    console.log(`User joined group: ${groupId}`);
  });

  socket.on("sendMessage", async (msg) => {
    const { groupId, sender, receiver, message, organisasi } = msg;

    if (!groupId || !sender || !message) {
      console.error("Missing required fields in sendMessage:", msg);
      return;
    }
    const formattedReceiver = receiver.map((user) => ({ user, read: false }));
    // Mengirim pesan ke semua member dalam grup
    liveChatIo.to(groupId).emit("receiveMessage", msg);

    try {
      const chat = new Chat({
        groupId,
        organisasi,
        sender,
        receiver: formattedReceiver, // Pastikan receiver adalah array
        message,
        timestamp: new Date(),
        read: false,
      });
      await chat.save();
    } catch (error) {
      console.error("Error saving message:", error);
    }
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});
const whatsapp = io.of("/whatsapp");
initializeWhatsApp(whatsapp);
// API untuk admin mengambil chat
app.post("/assign-chat", async (req, res) => {
  try {
    const { chatId, admin, userName } = req.body;
    if (!chatId || !admin || !userName)
      return res
        .status(400)
        .json({ success: false, error: "Chat ID dan admin diperlukan" });

    const assignedAdmin = await assignAdmin(chatId, admin, userName);
    res.json({
      success: true,
      message: `Chat ${chatId} ditugaskan ke ${assignedAdmin}`,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// API untuk mendapatkan admin yang menangani chat
app.get("/get-assigned-admin", async (req, res) => {
  try {
    const { chatId } = req.query;
    if (!chatId)
      return res
        .status(400)
        .json({ success: false, error: "Chat ID diperlukan" });

    const assignedAdmin = await getAssignedAdmin(chatId);
    console.log(assignedAdmin, "assignedAdmin");

    const dataChat = await ChatLog.find({ chatId: chatId });
    console.log(dataChat, "dataChat");
    res.json({
      success: true,
      admin: assignedAdmin || "Belum ditugaskan",
      data: dataChat,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
let isInitializing = false;

function safeInitialize(whatsapp) {
  if (isInitializing) {
    console.log("⚠️ Initialization already in progress, skipping...");
    return;
  }
  isInitializing = true;

  return initializeWhatsApp(whatsapp)
    .catch((err) => console.error("Error initializing WhatsApp:", err))
    .finally(() => {
      isInitializing = false;
    });
}

function registerWhatsAppSocket(socket, whatsapp) {
  // Hapus listener lama untuk mencegah leak
  socket.removeAllListeners("requestQr");
  socket.removeAllListeners("checkStatus");
  socket.removeAllListeners("logout");
  socket.removeAllListeners("disconnect");

  // Kirim status awal
  socket.emit("status", { status: getSessionStatus() });
  if (getQrCodeData()) {
    socket.emit("qrCode", { qr: getQrCodeData() });
  }

  // Request QR
  let isRequestingQR = false;

  socket.on("requestQr", async () => {
    if (isRequestingQR) {
      console.log(
        `⏳ QR request from ${socket.id} ignored (already processing)`
      );
      return;
    }
    isRequestingQR = true;

    try {
      console.log("QR Code requested from:", socket.id);
      const currentClient = getClient();
      const currentStatus = getSessionStatus();

      const needsInit =
        !currentClient ||
        ["DISCONNECTED", "notLogged", "qrReadFail", "waitForLogin"].includes(
          currentStatus
        );

      if (needsInit) {
        console.log("Initializing new WhatsApp session...");
        if (currentClient) {
          await destroyWhatsAppSession();
        }
        await safeInitialize(whatsapp);
      } else {
        socket.emit("status", { status: currentStatus });
        const qrData = getQrCodeData();
        if (qrData && !["isLogged", "successChat"].includes(currentStatus)) {
          socket.emit("qrCode", { qr: qrData });
        }
      }
    } catch (error) {
      console.error("Error in requestQr:", error);
      socket.emit("status", { status: "ERROR", message: error.message });
    } finally {
      isRequestingQR = false;
    }
  });

  // Check Status
  socket.on("checkStatus", async () => {
    try {
      const status = await getSessionStatus();
      socket.emit("status", { status });
      console.log("Current status:", status);

      const needsRestart = [
        "qrReadFail",
        "notLogged",
        "waitForLogin",
        "DISCONNECTED",
      ].includes(status);
      if (needsRestart) {
        console.log("Session needs restart, reinitializing...");
        await destroyWhatsAppSession();
        await safeInitialize(whatsapp);
      }
    } catch (error) {
      console.error("Error fetching session status:", error);
      socket.emit("status", {
        status: "ERROR",
        message: "Gagal mendapatkan status",
      });
    }
  });

  // Logout
  socket.on("logout", async () => {
    try {
      console.log("Logout request from:", socket.id);
      await destroyWhatsAppSession();
      whatsapp.emit("status", { status: "DISCONNECTED" });
      whatsapp.emit("logoutSuccess", {
        message: "WhatsApp session terminated successfully",
        timestamp: new Date(),
      });
      console.log("Logout successful");
    } catch (error) {
      console.error("Error during logout:", error);
      socket.emit("logoutError", {
        message: "Failed to terminate WhatsApp session",
        error: error.message,
      });
    }
  });

  // Disconnect
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
}

// Saat koneksi baru ke namespace WhatsApp
whatsapp.on("connection", (socket) => {
  console.log("User connected to WhatsApp namespace:", socket.id);
  registerWhatsAppSocket(socket, whatsapp);
});

app.post("/send-message", async (req, res) => {
  try {
    const { chatId, message, adminRole, userName } = req.body;

    await sendMessage(chatId, message, adminRole, userName);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      userName: userName,
      message,
      timestamp: new Date(),
      fromMe: true,
    });
    res.json({ success: true, message: "Pesan terkirim!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/send-message-change-status", async (req, res) => {
  try {
    const { chatId, message, adminRole, userName } = req.body;

    await sendMessageChangeStatus(chatId, message, adminRole);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      message,
      timestamp: new Date(),
      fromMe: true,
    });
    res.json({ success: true, message: "Pesan terkirim!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/send-message-quotation", async (req, res) => {
  try {
    const { chatId, message, adminRole } = req.body;

    await sendMessageQuotation(chatId, message, adminRole);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      message,
      timestamp: new Date(),
      fromMe: true,
    });
    res.json({ success: true, message: "Pesan terkirim!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/send-message-change-status-image", async (req, res) => {
  try {
    const { chatId, message, adminRole, imagePath } = req.body;

    await sendMessageChangeStatusImage(chatId, message, adminRole, imagePath);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      message,
      timestamp: new Date(),
      fromMe: true,
    });
    res.json({ success: true, message: "Pesan terkirim!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/send-message-quotation-image", async (req, res) => {
  try {
    const { chatId, message, adminRole, imagePath } = req.body;

    await sendMessageQuotationImage(chatId, message, adminRole, imagePath);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      message,
      timestamp: new Date(),
      fromMe: true,
    });
    res.json({ success: true, message: "Pesan terkirim!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, "uploads")); // Simpan di folder /uploads
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname)); // Format nama unik
  },
});

const upload = multer({ storage });
app.post("/send-image", upload.single("image"), async (req, res) => {
  try {
    const { chatId, caption, adminRole, userName } = req.body;
    const imageUrl = `${req.protocol}://${req.get("host")}/uploads/${
      req.file.filename
    }`;

    // Pastikan admin yang mengirim memiliki hak akses
    const assignedAdmin = await getAssignedAdmin(chatId);
    if (!assignedAdmin || assignedAdmin !== adminRole) {
      return res.status(403).json({
        success: false,
        message: "Anda tidak memiliki izin untuk mengirim gambar ini.",
      });
    }

    // Kirim gambar via WhatsApp
    await sendImage(chatId, imageUrl, caption || "", adminRole, userName);
    whatsapp.emit("receiveMessage", {
      chatId,
      sender: adminRole,
      userName: userName,
      message: imageUrl,
      timestamp: new Date(),
      fromMe: true,
    });
    // Simpan log ke database
    // await ChatLog.create({
    //   chatId,
    //   sender: adminRole,
    //   message: imageUrl,
    //   timestamp: new Date(),
    //   fromMe: true,
    // });

    res.json({ success: true, message: "Gambar berhasil dikirim!", imageUrl });
  } catch (error) {
    console.error("Error sending image:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/uploads", upload.single("image"), (req, res) => {
  try {
    console.log(req);

    const imageUrl = `${req.protocol}://${req.get("host")}/uploads/${
      req.file.filename
    }`;
    res.json({ success: true, message: "Gambar berhasil dikirim!", imageUrl });
  } catch (error) {
    console.error("Error sending image:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/broadcast", async (req, res) => {
  try {
    const { numbers, message } = req.body;
    if (!message || !message.text)
      return res
        .status(400)
        .json({ success: false, error: "Message text is required" });

    await broadcastMessage(numbers, message);
    res.json({ success: true, message: "Broadcast berhasil!" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/all-chat", async (req, res) => {
  try {
    const { limit } = req.query;
    const lim = limit ? parseInt(limit) : 50;

    // Ambil semua chat yang sudah di-assign dan di-end
    const assignedChats = await AssignedChats.find({}, "chatId");
    const closedChats = await ClosedChat.find({}, "chatId");

    const assignedChatIds = assignedChats.map((chat) => chat.chatId);
    const closedChatIds = closedChats.map((chat) => chat.chatId);

    // Ambil hanya chat yang belum di-assign dan belum di-end, satu chatId satu chat terbaru
    const chats = await ChatLog.aggregate([
      {
        $match: {
          chatId: { $nin: [...assignedChatIds, ...closedChatIds] },
        },
      },
      {
        $sort: { timestamp: -1 }, // Urutkan berdasarkan timestamp terbaru
      },
      {
        $group: {
          _id: "$chatId", // Group berdasarkan chatId
          chatId: { $first: "$chatId" },
          sender: { $first: "$sender" },
          message: { $first: "$message" },
          timestamp: { $first: "$timestamp" },
          fromMe: { $first: "$fromMe" },
        },
      },
      {
        $sort: { timestamp: -1 }, // Urutkan lagi berdasarkan timestamp terbaru
      },
      {
        $limit: lim,
      },
    ]);

    // === Hitung unread count langsung dari ChatLog (sama seperti all-chat-assign) ===
    const chatIds = chats.map((c) => c.chatId);

    const unreadCounts = await ChatLog.aggregate([
      {
        $match: {
          chatId: { $in: chatIds },
          fromMe: false,
          isRead: false,
        },
      },
      {
        $group: {
          _id: "$chatId",
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = unreadCounts.reduce((acc, item) => {
      acc[item._id] = item.count;
      return acc;
    }, {});

    const result = chats.map((chat) => ({
      ...chat,
      unreadCount: unreadMap[chat.chatId] || 0,
    }));

    res.json({ success: true, chats: result });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/all-chat-assign", async (req, res) => {
  try {
    const { status, limit, user, userName } = req.query;
    const lim = limit ? parseInt(limit) : 50;
    let chats = [];

    if (status === "Assigned") {
      const assignedChats = await AssignedChats.find(
        { user, userName },
        "chatId assignedAt"
      );

      const closedChats = await ClosedChat.find(
        {
          chatId: { $in: assignedChats.map((a) => a.chatId) },
          userName,
        },
        "chatId closedAt"
      );

      const filteredAssignedChats = assignedChats.filter((assigned) => {
        const closedRecord = closedChats.find(
          (closed) => closed.chatId.toString() === assigned.chatId.toString()
        );
        if (closedRecord) {
          return (
            new Date(assigned.assignedAt) > new Date(closedRecord.closedAt)
          );
        }
        return true;
      });

      const assignedChatIds = filteredAssignedChats.map((chat) =>
        chat.chatId.toString()
      );

      const query = { chatId: { $in: assignedChatIds } };

      chats = await ChatLog.aggregate([
        { $match: query },
        { $sort: { timestamp: -1 } },
        {
          $group: {
            _id: "$chatId",
            chatId: { $first: "$chatId" },
            sender: { $first: "$sender" },
            message: { $first: "$message" },
            timestamp: { $first: "$timestamp" },
            fromMe: { $first: "$fromMe" },
          },
        },
        { $sort: { timestamp: -1 } },
        { $limit: lim },
      ]);
    } else if (status === "Unassigned") {
      const closedChats = await ClosedChat.find({}, "chatId closedAt");

      const latestChats = await ChatLog.aggregate([
        { $sort: { timestamp: -1 } },
        {
          $group: {
            _id: "$chatId",
            chatId: { $first: "$chatId" },
            sender: { $first: "$sender" },
            message: { $first: "$message" },
            timestamp: { $first: "$timestamp" },
            fromMe: { $first: "$fromMe" },
          },
        },
      ]);

      const assignedChats = await AssignedChats.find({}, "chatId assignedAt");
      const assignedMap = assignedChats.reduce((acc, item) => {
        acc[item.chatId.toString()] = item.assignedAt;
        return acc;
      }, {});

      const unassignedChats = latestChats.filter((chat) => {
        const chatIdStr = chat.chatId.toString();
        if (assignedMap[chatIdStr]) return false;

        const closedRecord = closedChats.find(
          (c) => c.chatId.toString() === chatIdStr
        );

        if (!closedRecord) return true;

        return new Date(chat.timestamp) > new Date(closedRecord.closedAt);
      });

      chats = unassignedChats.slice(0, lim);
    } else if (status === "Resolved") {
      const closedChats = await ClosedChat.find(
        { admin: user, userName },
        "chatId"
      );
      const closedChatIds = closedChats.map((c) => c.chatId.toString());
      const query = { chatId: { $in: closedChatIds } };

      chats = await ChatLog.aggregate([
        { $match: query },
        { $sort: { timestamp: -1 } },
        {
          $group: {
            _id: "$chatId",
            chatId: { $first: "$chatId" },
            sender: { $first: "$sender" },
            message: { $first: "$message" },
            timestamp: { $first: "$timestamp" },
            fromMe: { $first: "$fromMe" },
          },
        },
        { $sort: { timestamp: -1 } },
        { $limit: lim },
      ]);
    }

    // === Hitung unread count langsung dari ChatLog ===
    const chatIds = chats.map((c) => c.chatId);

    const unreadCounts = await ChatLog.aggregate([
      {
        $match: {
          chatId: { $in: chatIds },
          fromMe: false,
          isRead: false,
        },
      },
      {
        $group: {
          _id: "$chatId",
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = unreadCounts.reduce((acc, item) => {
      acc[item._id] = item.count;
      return acc;
    }, {});

    const result = chats.map((chat) => ({
      ...chat,
      unreadCount: unreadMap[chat.chatId] || 0,
    }));

    res.json({ success: true, chats: result });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/all-chat-assign2", async (req, res) => {
  try {
    const { status, limit } = req.query;
    const chats = await ChatLog.find();

    console.log(chats, "chats logsss");

    res.json({ success: true, chats });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.get("/all-chat-change-status", async (req, res) => {
  try {
    const { status, limit } = req.query;
    const chats = await ChatLogChangeStatus.find();

    console.log(chats, "chats logsssS");

    res.json({ success: true, chats });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.get("/all-chat-quatation", async (req, res) => {
  try {
    const { status, limit } = req.query;
    const chats = await ChatLogQuotation.find();

    res.json({ success: true, chats });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.post("/end-chat", async (req, res) => {
  try {
    const { chatId, admin, userName } = req.body;

    if (!chatId || !admin || !userName) {
      return res.status(400).json({
        success: false,
        message: "chatId, admin atau username diperlukan!",
      });
    }

    // Simpan waktu percakapan ditutup
    await endChat(chatId, admin, userName);

    res.json({
      success: true,
      message: `Percakapan dengan ${chatId} telah ditutup oleh ${admin}.`,
    });
  } catch (error) {
    console.error("Error ending chat:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
app.get("/all-closed-chat", async (req, res) => {
  try {
    const { userName } = req.query;

    // Ambil semua chat yang sudah di-assign dan di-end
    // const assignedChats = await AssignedChats.find({}, "chatId");
    const closedChats = await ClosedChat.find({ userName });

    res.json({ success: true, closedChats });
  } catch (error) {
    console.error("Error fetching chats:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get("/first-response-handling", async (req, res) => {
  try {
    const { userName } = req.query;
    if (!userName) {
      return res
        .status(400)
        .json({ success: false, message: "userName is required" });
    }

    // Ambil semua closed chat berdasarkan userName
    const closedChats = await ClosedChat.find({ userName });

    // Ambil semua response_time berdasarkan userName, diurutkan berdasarkan respondedAt
    const responseTimes = await ResponseTime.find({ userName }).sort({
      respondedAt: 1,
    });

    let firstResponseTimes = {};

    for (let response of responseTimes) {
      const { chatId, respondedAt, responseTime } = response;

      // Cari semua closed records untuk chatId ini
      const closedRecords = closedChats.filter(
        (closed) => closed.chatId === chatId
      );

      if (closedRecords.length === 0) {
        // Jika belum pernah di-end, simpan response pertama
        if (!firstResponseTimes[chatId]) {
          firstResponseTimes[chatId] = { respondedAt, responseTime };
        }
      } else {
        // Urutkan closed records berdasarkan closedAt (ascending)
        closedRecords.sort((a, b) => a.closedAt - b.closedAt);

        let isAfterLastClosed = true; // Untuk mendeteksi chat baru setelah end chat terakhir

        for (let i = 0; i < closedRecords.length; i++) {
          const closedAt = closedRecords[i].closedAt;

          if (respondedAt < closedAt) {
            // Jika response terjadi sebelum closed chat, simpan jika belum ada datanya
            if (!firstResponseTimes[chatId]) {
              firstResponseTimes[chatId] = { respondedAt, responseTime };
            }
            isAfterLastClosed = false; // Tidak ada chat baru setelah end chat
          } else if (i === closedRecords.length - 1 && respondedAt > closedAt) {
            // Jika ini adalah closedAt terakhir dan response terjadi setelahnya
            if (
              !firstResponseTimes[chatId] ||
              respondedAt < firstResponseTimes[chatId].respondedAt
            ) {
              firstResponseTimes[chatId] = { respondedAt, responseTime };
            }
          }
        }

        // Jika tidak ada response sebelum closedAt dan ada response baru setelah closedAt terakhir
        if (
          isAfterLastClosed &&
          (!firstResponseTimes[chatId] ||
            respondedAt < firstResponseTimes[chatId].respondedAt)
        ) {
          firstResponseTimes[chatId] = { respondedAt, responseTime };
        }
      }
    }

    res.json({ success: true, firstResponseTimes });
  } catch (error) {
    console.error("Error fetching first response handling:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

server.listen(3001, "0.0.0.0", () => {
  console.log("Server is running on http://0.0.0.0:3001");
});
