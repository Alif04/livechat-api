const mongoose = require("mongoose");

const GroupSchema = new mongoose.Schema({
    members: { type: [String], required: true },
    orderId: { type: String, required: false },
    createdAt: { type: Date, default: Date.now },
    
    // Optional enhancements:
    lastActivity: { type: Date, default: Date.now },
    messageCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true }
});
module.exports = mongoose.model("Group", GroupSchema);
