const mongoose = require("mongoose");

// ✅ Import model supaya bisa dipakai migrasi
const ChatLog = require("./models/ChatLog");

// ✅ FIXED CONNECTION FUNCTION - COMPATIBLE OPTIONS ONLY
const connectDB = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    console.log('🔗 MongoDB URI: mongodb://127.0.0.1:27017/live-chat');
    
    const conn = await mongoose.connect("mongodb://127.0.0.1:27017/live-chat", {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      heartbeatFrequencyMS: 10000,
    });

    console.log(`✅ MongoDB Connected Successfully!`);
    console.log(`📍 Host: ${conn.connection.host}`);
    console.log(`🗂️ Database: ${conn.connection.name}`);

    // 🔄 Jalankan migrasi otomatis setelah connect
    await runMigrations();

  } catch (error) {
    console.error('❌ MongoDB Connection Failed:', error.message);
    
    if (error.message.includes('ECONNREFUSED')) {
      console.error('💡 Solution: MongoDB service is not running');
      console.error('   Windows: net start MongoDB');
      console.error('   macOS: brew services start mongodb-community');
      console.error('   Linux: sudo systemctl start mongod');
    } else if (error.message.includes('authentication')) {
      console.error('💡 Solution: Check MongoDB username/password');
    } else if (error.message.includes('timeout')) {
      console.error('💡 Solution: Check if MongoDB is accessible on port 27017');
    } else if (error.message.includes('not supported')) {
      console.error('💡 Solution: Using compatible connection options');
    }
    
    console.error('🔄 Will retry connection in 5 seconds...');
    setTimeout(connectDB, 5000); // Retry after 5 seconds
  }
};

// ✅ MIGRATION FUNCTION
const runMigrations = async () => {
  try {
    console.log("🚀 Running migrations...");

    // Tambahkan field isRead = false untuk dokumen lama
    const result = await ChatLog.updateMany(
      { isRead: { $exists: false } },
      { $set: { isRead: false } }
    );

    console.log(`✅ Migration complete: ${result.modifiedCount} documents updated.`);
  } catch (err) {
    console.error("❌ Migration error:", err.message);
  }
};

// ✅ CONNECTION EVENT LISTENERS
mongoose.connection.on('connected', () => {
  console.log('✅ Mongoose connected to MongoDB');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ Mongoose connection error:', err.message);
});

mongoose.connection.on('disconnected', () => {
  console.log('⚠️ Mongoose disconnected from MongoDB');
  console.log('🔄 Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  console.log('🔄 Mongoose reconnected to MongoDB');
});

// ✅ HANDLE APP TERMINATION GRACEFULLY
process.on('SIGINT', async () => {
  try {
    await mongoose.connection.close();
    console.log('📴 MongoDB connection closed through app termination');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error closing MongoDB connection:', error);
    process.exit(1);
  }
});

process.on('SIGTERM', async () => {
  try {
    await mongoose.connection.close();
    console.log('📴 MongoDB connection closed through SIGTERM');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error closing MongoDB connection:', error);
    process.exit(1);
  }
});

// ✅ START THE CONNECTION
connectDB();

module.exports = mongoose;
