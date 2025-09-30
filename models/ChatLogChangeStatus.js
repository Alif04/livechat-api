const mongoose = require("mongoose");

const chatLogChanegStatusSchema = new mongoose.Schema({
  chatId: String,
  sender: String,
  userName: String,
  message: String,
  timestamp: Date,
});

module.exports = mongoose.model("ChatLogChangeStatus", chatLogChanegStatusSchema, "chat_logs_change_status_db");
