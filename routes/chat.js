const express = require("express");
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Chat = require("../models/Chat");
const Group = require("../models/Group");
const router = express.Router();
const Organization = require("../models/Organization");
// Mendapatkan semua pesan dalam grup
router.get("/messages/:groupId", async (req, res) => {
    const { groupId } = req.params;

    try {
        const messages = await Chat.find({ groupId }).sort({ timestamp: 1 });
    
        res.json(messages);
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch messages" });
    }
});
router.get("/messages", async (req, res) => {

    try {
        const messages = await Chat.find({ read: false, }).sort({ timestamp: 1 });
    
        res.json(messages);
    } catch (err) {
        res.status(500).json({ message: "Failed to fetch messages" });
    }
});
router.get("/previousChats/:type", async (req, res) => {
     // Validasi tipe
     const { type } = req.params;        
        const groups = await Group.find({
            members: { $in: [type] }
        });
            res.json({ success: true, groups });
    // Ambil data berdasarkan tipe
    // let name;
    // if (type === 'vendor') {
    //     const vendor = await Vendor.findOne({ userId: userId });
    //     if (!vendor) {
    //         return res.status(404).json({ success: false, message: "Vendor not found" });
    //     }
    //     name = vendor.name;
    // } else if (type === 'store') {
    //     const store = await Store.findOne({ userId: userId });
    //     if (!store) {
    //         return res.status(404).json({ success: false, message: "Store not found" });
    //     }
    //     name = store.name;
    // }

    // // Cari grup yang memiliki member dengan nama yang cocok
    


});


// Get stores for logged-in user

// Create chat group
router.post("/createGroup", async (req, res) => {
    const { option, vendor, store, role, role_admin, orderId } = req.body;

    try {
        let members = [role_admin];

        // Build members array based on option and role
        if (option === "vendor" && role === "Admin HO") {
            members.push(vendor.name);
        } else if (option === "store" && role === "Admin HO") {
            members.push(store.name);
        } else if (option === "id" && role === "Admin HO") {
            members.push(store.name, vendor.name);
        } else if (option === 'ho' && role === "Store CS") {
            members.push(store);
        } else if (option === 'vendor' && role === "Store CS") {
            members.push(store, vendor.name);
        } else if (option === 'id' && role === "Store CS") {
            members.push(store, vendor.name);
        } else if (option === 'ho' && role === "Owner Vendor") {
            members.push(vendor);
        } else if (option === 'store' && role === "Owner Vendor") {
            members.push(store.name, vendor);
        } else if (option === 'id' && role === "Owner Vendor") {
            members.push(store.name, vendor);
        }

        // Sort members untuk konsistensi pencarian
        const sortedMembers = [...members].sort();

        console.log(`Searching for existing group with members: ${sortedMembers.join(', ')}`);

        // Cek apakah sudah ada group dengan members yang sama
        const existingGroup = await Group.findOne({
            members: { 
                $all: sortedMembers, 
                $size: sortedMembers.length 
            }
        }).sort({ createdAt: -1 }); // Ambil yang terbaru jika ada multiple

        if (existingGroup) {
            console.log(`Existing group found: ${existingGroup._id} with members: ${existingGroup.members.join(', ')}`);
            
            // Update lastActivity jika ada field ini di model
            try {
                await Group.findByIdAndUpdate(existingGroup._id, {
                    $set: { lastActivity: new Date() }
                });
            } catch (updateError) {
                // Ignore error jika field lastActivity tidak ada di model
                console.log("Note: lastActivity field not found in model, skipping update");
            }

            res.json({ 
                success: true, 
                groupId: existingGroup._id, 
                group: existingGroup,
                isExisting: true,
                message: "Mengarahkan ke chat yang sudah ada"
            });
        } else {
            // Buat group baru
            const groupData = { 
                members: sortedMembers
            };
            
            // Tambahkan orderId jika ada
            if (orderId) {
                groupData.orderId = orderId;
            }
            
            // Tambahkan lastActivity jika model mendukung
            try {
                groupData.lastActivity = new Date();
            } catch (error) {
                // Ignore jika field tidak ada
            }
            
            const group = new Group(groupData);
            await group.save();
            
            console.log(`New group created: ${group._id} with members: ${group.members.join(', ')}`);

            res.json({ 
                success: true, 
                groupId: group._id, 
                group: group,
                isExisting: false,
                message: "Group chat baru telah dibuat"
            });
        }
    } catch (error) {
        console.error("Error in createGroup:", error);
        res.status(500).json({ success: false, message: "Failed to create or find group" });
    }
});

router.get("/groups/search", async (req, res) => {
    const { members } = req.query; // Expected: comma-separated string
    
    try {
        if (!members) {
            return res.status(400).json({ success: false, message: "Members parameter required" });
        }

        const memberArray = members.split(',').map(m => m.trim()).sort();
        
        const groups = await Group.find({
            members: { 
                $all: memberArray, 
                $size: memberArray.length 
            }
        }).sort({ createdAt: -1 });

        res.json({ 
            success: true, 
            groups: groups,
            count: groups.length,
            searchedMembers: memberArray
        });
    } catch (error) {
        console.error("Error searching groups:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get("/groups/member/:memberName", async (req, res) => {
    const { memberName } = req.params;
    
    try {
        const groups = await Group.find({
            members: memberName
        }).sort({ createdAt: -1 });

        res.json({ 
            success: true, 
            groups: groups,
            count: groups.length,
            member: memberName
        });
    } catch (error) {
        console.error("Error fetching member groups:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// NEW: Get group statistics
router.get("/groups/stats", async (req, res) => {
    try {
        const totalGroups = await Group.countDocuments();
        const groupsWithOrderId = await Group.countDocuments({ orderId: { $exists: true, $ne: null } });
        
        // Count groups by member count
        const memberCountStats = await Group.aggregate([
            {
                $project: {
                    memberCount: { $size: "$members" }
                }
            },
            {
                $group: {
                    _id: "$memberCount",
                    count: { $sum: 1 }
                }
            },
            {
                $sort: { _id: 1 }
            }
        ]);

        // Count most active members
        const memberStats = await Group.aggregate([
            { $unwind: "$members" },
            {
                $group: {
                    _id: "$members",
                    groupCount: { $sum: 1 }
                }
            },
            { $sort: { groupCount: -1 } },
            { $limit: 10 }
        ]);

        res.json({
            success: true,
            stats: {
                totalGroups,
                groupsWithOrderId,
                groupsWithoutOrderId: totalGroups - groupsWithOrderId,
                memberCountDistribution: memberCountStats,
                mostActiveMembers: memberStats
            }
        });
    } catch (error) {
        console.error("Error fetching group stats:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});


router.delete("/delete/:id", async (req, res) => {
    const { id } = req.params;      
    try {
        const group = await Group.deleteOne({_id: id});
    
        res.json({ success: true, message: "Success to delete group" });
    } catch (error) {
        console.log(error);
        
        res.status(500).json({ success: false, message: "Failed to delete group" });
    }
});

//get organisasi
router.get("/organisasi/:type", async (req, res) => {
    // Validasi tipe
    const { type } = req.params;        
       const groups = await Organization.findOne({
           name: { $in: [type] }
       });
           res.json({ success: true, groups });
  

});

router.post("/organisasi", async (req, res) => {
    const { id, deskripsi } = req.body;

    try {
        // Validasi tipe dan input
        if (!id || !deskripsi) {
            return res.status(400).json({ success: false, message: "ID dan deskripsi diperlukan" });
        }

        // Update deskripsi organisasi berdasarkan ID
        const result = await Organization.updateOne(
            { _id: id }, // Kriteria pencarian
            { $set: { description: deskripsi } } // Data baru untuk di-update
        );

        if (result.modifiedCount === 0) {
            return res.status(404).json({ success: false, message: "Organisasi tidak ditemukan atau deskripsi tidak berubah" });
        }

        res.json({ success: true, message: "Deskripsi berhasil diperbarui", result });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Terjadi kesalahan pada server", error });
    }
});

//uodate status
router.put("/status/:id", async (req, res) => {
    const { id } = req.params;
    const { sender } = req.body; // Siapa yang membaca pesan

    try {
        const result = await Chat.updateMany(
            { groupId: id, "receiver.user": sender }, // Cari chat dengan receiver yg cocok
            {
                $set: { "receiver.$.read": true }, // Tandai bahwa sender sudah membaca
            }
        );

        // Periksa apakah semua receiver sudah membaca
        const chats = await Chat.find({ groupId: id });
        for (const chat of chats) {
            const allRead = chat.receiver.every(r => r.read === true);
            if (allRead) {
                await Chat.updateOne({ _id: chat._id }, { $set: { read: true } });
            }
        }

        res.json({ success: true, message: "Success to Update Read Status" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Failed to update Read Status" });
    }
});
router.get("/unread/:id", async (req, res) => {
    const { id } = req.params;      
    try {
        const unreadCount = await Chat.find({
            groupId: id,
            read: false,
        });
        res.json({ success: true, unreadCount });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "Failed to fetch unread count" });
    }
});


// Pastikan folder uploads ada
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// Konfigurasi multer
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        const filename = `${Date.now()}-${file.originalname}`;
        cb(null, filename);
    }
});

const upload = multer({ storage: storage });

// Endpoint upload file
router.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: 'File tidak ditemukan' });
    }
    const fileUrl = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
    res.json({
        success: true,
        message: 'File berhasil diupload',
        fileUrl: fileUrl
    });
});


module.exports = router;
