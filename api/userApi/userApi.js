const express = require("express");
const quard = require("../../helpers/guard");
const path = require("path");
const multer = require("multer");
const { verifyToken } = require("../../helpers/tokenAuth");
const upload = require("../../helpers/upload");
const { userCtrl } = require("../../controllers/userCtrl");

const router = express.Router();

router.post("/registration", userCtrl.createUser);
router.post("/resend-verification", userCtrl.resendVerification);
router.get("/verify-email", userCtrl.verifyEmail);

router.post("/login", userCtrl.login);
router.post("/logout", verifyToken, userCtrl.logout);

router.get("/hello", express.json(), userCtrl.hello);

router.post("/user/messages/send", verifyToken, userCtrl.sendMessage);

router.get("/user/messages", verifyToken, userCtrl.getMessages);

router.get("/users", verifyToken, userCtrl.getUsers);

router.get(
  "/users/current",
  verifyToken,
  userCtrl.findUserByToken
);
router.patch("/users/current/nickname", verifyToken, userCtrl.updateNickname);

router.get("/messages/", userCtrl.fetchMessages);

router.patch(
  "/avatars",
  verifyToken,
  upload.single("avatar"),
  userCtrl.cloudAvatar
);

router.post(
  "/message/delete",
  verifyToken,
  userCtrl.deleteMessage
);

router.post(
  "/message/update",
  verifyToken,
  userCtrl.updateMessage
);

router.post("/img", verifyToken, upload.single("img"), userCtrl.uploadImg);

router.get("/privateHistory", verifyToken, userCtrl.fetchPrivateHistory);

module.exports = router;
