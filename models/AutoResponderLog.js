const mongoose = require("mongoose");

const autoResponderLogSchema = new mongoose.Schema({
  chatId: { type: String, required: true, unique: true },
  lastSentAt: { type: Date, required: true }
});

const AutoResponderLog = mongoose.model("AutoResponderLog", autoResponderLogSchema);

module.exports = AutoResponderLog;
