const mongoose = require("mongoose");

const ChatSchema = new mongoose.Schema({
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "Group", required: true },
    organisasi: { type: String },
    sender: { type: String, required: true },
    receiver: [
        {
            user: { type: String, required: true }, // Nama penerima
            read: { type: Boolean, default: false } // Status baca per receiver
        }
    ],
    message: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    read: { type: Boolean, default: false } // Status read global
});

module.exports = mongoose.model("Chat", ChatSchema);
