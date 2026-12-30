using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace DshPetExtendedPatcher
{
    internal static class Program
    {
        public const string TARGET_UPSTREAM_VERSION = "0.4.15";
        public const string EXTENDED_MARKER = "0.4.15-ext.3";
        public const string PAYLOAD_RESOURCE_NAME = "dsh-pet-extended-payload.zip";
        public const string ICON_RESOURCE_NAME = "dsh-pet-extended.ico";
        public const string SHORTCUT_NAME = "dsh-pet 加强版.lnk";
        public const string ICON_FILE_NAME = "dsh-pet-extended.ico";

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int dwProcessId);

        [STAThread]
        private static int Main(string[] args)
        {
            try { SetProcessDPIAware(); } catch { }

            if (args != null && args.Length > 0)
            {
                try { AttachConsole(-1); } catch { }
                return RunCli(args);
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
            return 0;
        }

        private static int RunCli(string[] args)
        {
            string cmd = (args[0] ?? "").Trim().ToLowerInvariant();
            string dir = args.Length >= 2 ? args[1] : "";
            bool createLan = false;
            bool createShortcut = false;
            for (int i = 2; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--lan-script", StringComparison.OrdinalIgnoreCase))
                    createLan = true;
                else if (string.Equals(args[i], "--desktop-shortcut", StringComparison.OrdinalIgnoreCase))
                    createShortcut = true;
            }

            try
            {
                if (cmd == "--inspect")
                {
                    InspectResult info = PatchEngine.InspectDirectory(dir);
                    Console.WriteLine("Valid=" + info.IsValid + " Version=" + info.Version + " Patched=" + info.IsPatched + " HasBackup=" + info.HasBackup + " BackupClean=" + info.BackupIsClean + " Running=" + info.IsRunning + " Message=" + info.Message);
                    return info.IsValid ? 0 : 2;
                }
                if (cmd == "--apply")
                {
                    PatchEngine.ApplyPatch(dir, createLan, createShortcut, delegate(string m) { Console.WriteLine(m); });
                    return 0;
                }
                if (cmd == "--restore")
                {
                    PatchEngine.RestoreOriginal(dir, delegate(string m) { Console.WriteLine(m); });
                    return 0;
                }
                Console.Error.WriteLine("Usage: patcher.exe [--inspect <dir> | --apply <dir> [--lan-script] [--desktop-shortcut] | --restore <dir>]");
                return 1;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("ERROR: " + ex.Message);
                return 1;
            }
        }
    }

    internal sealed class InspectResult
    {
        public bool IsValid;
        public bool IsPatched;
        public bool HasBackup;
        public bool BackupIsClean;
        public string BackupError;
        public bool IsRunning;
        public string Dir;
        public string ExePath;
        public string AsarPath;
        public string BackupPath;
        public string Version;
        public string ExtendedVersion;
        public string Message;
    }

    internal sealed class AsarFileEntry
    {
        public bool FromOriginal;
        public long OriginalOffset;
        public long Size;
        public byte[] NewBytes;
        public bool Executable;
        public bool Unpacked;
        public string Link;
        public Dictionary<string, object> ExistingIntegrity;
    }

    internal static class AsarCodec
    {
        private const int INTEGRITY_BLOCK_SIZE = 4 * 1024 * 1024;

        public static Dictionary<string, object> ReadHeader(string asarPath, out long dataStart)
        {
            using (FileStream fs = new FileStream(asarPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                byte[] pre = new byte[16];
                if (fs.Read(pre, 0, 16) != 16)
                    throw new InvalidDataException("app.asar 文件头损坏（不足 16 字节）");

                uint sizePicklePayload = BitConverter.ToUInt32(pre, 0);
                uint headerPickleSize = BitConverter.ToUInt32(pre, 4);
                uint jsonLen = BitConverter.ToUInt32(pre, 12);

                if (sizePicklePayload != 4 || headerPickleSize < 8 || jsonLen == 0 || jsonLen > headerPickleSize)
                    throw new InvalidDataException("app.asar 格式异常，无法解析 Pickle 头");

                byte[] jsonBytes = new byte[jsonLen];
                int read = 0;
                while (read < (int)jsonLen)
                {
                    int n = fs.Read(jsonBytes, read, (int)jsonLen - read);
                    if (n <= 0) throw new InvalidDataException("app.asar JSON 头截断");
                    read += n;
                }

                dataStart = 8L + (long)headerPickleSize;
                string json = Encoding.UTF8.GetString(jsonBytes);
                JavaScriptSerializer ser = CreateSerializer();
                Dictionary<string, object> root = ser.Deserialize<Dictionary<string, object>>(json);
                if (root == null || !root.ContainsKey("files"))
                    throw new InvalidDataException("app.asar 根目录缺少 files 表");
                return root;
            }
        }

        public static byte[] ReadFileBytes(string asarPath, string relPath)
        {
            long dataStart;
            Dictionary<string, object> root = ReadHeader(asarPath, out dataStart);
            string[] parts = relPath.Replace('\\', '/').Trim('/').Split('/');
            Dictionary<string, object> cur = root;
            for (int i = 0; i < parts.Length; i++)
            {
                if (!cur.ContainsKey("files")) return null;
                Dictionary<string, object> files = cur["files"] as Dictionary<string, object>;
                if (files == null || !files.ContainsKey(parts[i])) return null;
                Dictionary<string, object> node = files[parts[i]] as Dictionary<string, object>;
                if (node == null) return null;
                if (i == parts.Length - 1)
                {
                    if (!node.ContainsKey("offset") || !node.ContainsKey("size")) return null;
                    long off = Convert.ToInt64(node["offset"]);
                    long size = Convert.ToInt64(node["size"]);
                    byte[] buf = new byte[size];
                    using (FileStream fs = new FileStream(asarPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    {
                        fs.Seek(dataStart + off, SeekOrigin.Begin);
                        int got = 0;
                        while (got < buf.Length)
                        {
                            int n = fs.Read(buf, got, buf.Length - got);
                            if (n <= 0) break;
                            got += n;
                        }
                    }
                    return buf;
                }
                cur = node;
            }
            return null;
        }

        public static void FlattenFiles(Dictionary<string, object> dirNode, string prefix, Dictionary<string, AsarFileEntry> map, HashSet<string> unpackedDirs = null)
        {
            if (dirNode == null || !dirNode.ContainsKey("files")) return;
            if (!string.IsNullOrEmpty(prefix) && unpackedDirs != null && dirNode.ContainsKey("unpacked") && Convert.ToBoolean(dirNode["unpacked"]))
            {
                unpackedDirs.Add(prefix);
            }
            Dictionary<string, object> files = dirNode["files"] as Dictionary<string, object>;
            if (files == null) return;

            foreach (KeyValuePair<string, object> kv in files)
            {
                string key = kv.Key;
                string rel = string.IsNullOrEmpty(prefix) ? key : (prefix + "/" + key);
                Dictionary<string, object> child = kv.Value as Dictionary<string, object>;
                if (child == null) continue;

                if (child.ContainsKey("files"))
                {
                    FlattenFiles(child, rel, map, unpackedDirs);
                }
                else
                {
                    AsarFileEntry entry = new AsarFileEntry();
                    entry.FromOriginal = true;
                    if (child.ContainsKey("link"))
                    {
                        entry.Link = Convert.ToString(child["link"]);
                    }
                    else if (child.ContainsKey("unpacked") && Convert.ToBoolean(child["unpacked"]))
                    {
                        entry.Unpacked = true;
                        entry.Size = child.ContainsKey("size") ? Convert.ToInt64(child["size"]) : 0;
                    }
                    else
                    {
                        entry.OffsetSafeSet(child);
                    }
                    if (child.ContainsKey("executable") && Convert.ToBoolean(child["executable"]))
                        entry.Executable = true;
                    if (child.ContainsKey("integrity") && child["integrity"] is Dictionary<string, object>)
                        entry.ExistingIntegrity = (Dictionary<string, object>)child["integrity"];
                    map[rel] = entry;
                }
            }
        }

        private static void OffsetSafeSet(this AsarFileEntry entry, Dictionary<string, object> child)
        {
            entry.OriginalOffset = child.ContainsKey("offset") ? Convert.ToInt64(child["offset"]) : 0;
            entry.Size = child.ContainsKey("size") ? Convert.ToInt64(child["size"]) : 0;
        }

        public static void WriteArchive(string originalAsarPath, long origDataStart, Dictionary<string, AsarFileEntry> entries, string outputAsarPath, HashSet<string> unpackedDirs = null)
        {
            List<string> sortedKeys = new List<string>(entries.Keys);
            sortedKeys.Sort(StringComparer.Ordinal);

            // Build directory tree and compute new offsets & integrity
            Dictionary<string, object> root = new Dictionary<string, object>();
            root["files"] = new Dictionary<string, object>();

            List<KeyValuePair<string, AsarFileEntry>> dataOrder = new List<KeyValuePair<string, AsarFileEntry>>();
            long nextOffset = 0;

            using (FileStream origFs = new FileStream(originalAsarPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                foreach (string rel in sortedKeys)
                {
                    AsarFileEntry entry = entries[rel];
                    Dictionary<string, object> node = new Dictionary<string, object>();
                    if (!string.IsNullOrEmpty(entry.Link))
                    {
                        node["link"] = entry.Link;
                    }
                    else if (entry.Unpacked)
                    {
                        node["size"] = entry.Size;
                        node["unpacked"] = true;
                        if (entry.Executable) node["executable"] = true;
                        if (entry.ExistingIntegrity != null) node["integrity"] = entry.ExistingIntegrity;
                    }
                    else
                    {
                        long size = entry.FromOriginal ? entry.Size : (long)entry.NewBytes.Length;
                        node["size"] = size;
                        node["offset"] = nextOffset.ToString();
                        if (entry.Executable) node["executable"] = true;

                        if (entry.FromOriginal && entry.ExistingIntegrity != null)
                        {
                            node["integrity"] = entry.ExistingIntegrity;
                        }
                        else if (entry.FromOriginal)
                        {
                            node["integrity"] = ComputeIntegrityFromStream(origFs, origDataStart + entry.OriginalOffset, size);
                        }
                        else
                        {
                            node["integrity"] = ComputeIntegrityFromBytes(entry.NewBytes);
                        }

                        dataOrder.Add(new KeyValuePair<string, AsarFileEntry>(rel, entry));
                        nextOffset += size;
                    }
                    InsertIntoTree(root, rel, node, unpackedDirs);
                }

                JavaScriptSerializer ser = CreateSerializer();
                string headerJson = ser.Serialize(root);
                byte[] jsonBytes = Encoding.UTF8.GetBytes(headerJson);
                int jsonLen = jsonBytes.Length;
                int alignedJsonLen = (jsonLen + 3) & ~3;
                int headerPayloadSize = 4 + alignedJsonLen;
                int headerPickleSize = 4 + headerPayloadSize;

                using (FileStream outFs = new FileStream(outputAsarPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    outFs.Write(BitConverter.GetBytes((uint)4), 0, 4);
                    outFs.Write(BitConverter.GetBytes((uint)headerPickleSize), 0, 4);
                    outFs.Write(BitConverter.GetBytes((uint)headerPayloadSize), 0, 4);
                    outFs.Write(BitConverter.GetBytes((uint)jsonLen), 0, 4);
                    outFs.Write(jsonBytes, 0, jsonLen);
                    int pad = alignedJsonLen - jsonLen;
                    for (int i = 0; i < pad; i++) outFs.WriteByte(0);

                    byte[] copyBuf = new byte[1024 * 1024];
                    foreach (KeyValuePair<string, AsarFileEntry> item in dataOrder)
                    {
                        AsarFileEntry e = item.Value;
                        if (e.FromOriginal)
                        {
                            origFs.Seek(origDataStart + e.OriginalOffset, SeekOrigin.Begin);
                            long remain = e.Size;
                            while (remain > 0)
                            {
                                int want = remain > copyBuf.Length ? copyBuf.Length : (int)remain;
                                int got = origFs.Read(copyBuf, 0, want);
                                if (got <= 0) throw new EndOfStreamException("读取原始 app.asar 数据截断: " + item.Key);
                                outFs.Write(copyBuf, 0, got);
                                remain -= got;
                            }
                        }
                        else
                        {
                            outFs.Write(e.NewBytes, 0, e.NewBytes.Length);
                        }
                    }
                    outFs.Flush();
                }
            }
        }

        private static void InsertIntoTree(Dictionary<string, object> root, string relPath, Dictionary<string, object> leaf, HashSet<string> unpackedDirs)
        {
            string[] parts = relPath.Split('/');
            Dictionary<string, object> cur = root;
            string dirRel = "";
            for (int i = 0; i < parts.Length - 1; i++)
            {
                dirRel = i == 0 ? parts[0] : (dirRel + "/" + parts[i]);
                Dictionary<string, object> files = (Dictionary<string, object>)cur["files"];
                if (!files.ContainsKey(parts[i]))
                {
                    Dictionary<string, object> dir = new Dictionary<string, object>();
                    if (unpackedDirs != null && unpackedDirs.Contains(dirRel))
                        dir["unpacked"] = true;
                    dir["files"] = new Dictionary<string, object>();
                    files[parts[i]] = dir;
                }
                cur = (Dictionary<string, object>)files[parts[i]];
            }
            Dictionary<string, object> targetFiles = (Dictionary<string, object>)cur["files"];
            targetFiles[parts[parts.Length - 1]] = leaf;
        }

        private static Dictionary<string, object> ComputeIntegrityFromBytes(byte[] data)
        {
            List<string> blocks = new List<string>();
            string wholeHash;
            using (SHA256 sha = SHA256.Create())
            {
                wholeHash = ToHex(sha.ComputeHash(data));
                if (data.Length == 0)
                {
                    blocks.Add(wholeHash);
                }
                else
                {
                    for (int off = 0; off < data.Length; off += INTEGRITY_BLOCK_SIZE)
                    {
                        int len = Math.Min(INTEGRITY_BLOCK_SIZE, data.Length - off);
                        blocks.Add(ToHex(sha.ComputeHash(data, off, len)));
                    }
                }
            }
            Dictionary<string, object> res = new Dictionary<string, object>();
            res["algorithm"] = "SHA256";
            res["hash"] = wholeHash;
            res["blockSize"] = INTEGRITY_BLOCK_SIZE;
            res["blocks"] = blocks;
            return res;
        }

        private static Dictionary<string, object> ComputeIntegrityFromStream(FileStream fs, long offset, long size)
        {
            fs.Seek(offset, SeekOrigin.Begin);
            List<string> blocks = new List<string>();
            string wholeHash;
            using (SHA256 wholeSha = SHA256.Create())
            {
                byte[] buf = new byte[65536];
                long remain = size;
                if (size == 0)
                {
                    wholeHash = ToHex(wholeSha.ComputeHash(new byte[0]));
                    blocks.Add(wholeHash);
                }
                else
                {
                    while (remain > 0)
                    {
                        long blockRemain = Math.Min(INTEGRITY_BLOCK_SIZE, remain);
                        using (SHA256 blockSha = SHA256.Create())
                        {
                            while (blockRemain > 0)
                            {
                                int want = (int)Math.Min(buf.Length, blockRemain);
                                int got = fs.Read(buf, 0, want);
                                if (got <= 0) throw new EndOfStreamException("计算校验和时读取截断");
                                wholeSha.TransformBlock(buf, 0, got, null, 0);
                                blockSha.TransformBlock(buf, 0, got, null, 0);
                                blockRemain -= got;
                                remain -= got;
                            }
                            blockSha.TransformFinalBlock(new byte[0], 0, 0);
                            blocks.Add(ToHex(blockSha.Hash));
                        }
                    }
                    wholeSha.TransformFinalBlock(new byte[0], 0, 0);
                    wholeHash = ToHex(wholeSha.Hash);
                }
            }
            Dictionary<string, object> res = new Dictionary<string, object>();
            res["algorithm"] = "SHA256";
            res["hash"] = wholeHash;
            res["blockSize"] = INTEGRITY_BLOCK_SIZE;
            res["blocks"] = blocks;
            return res;
        }

        private static string ToHex(byte[] hash)
        {
            StringBuilder sb = new StringBuilder(hash.Length * 2);
            for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
            return sb.ToString();
        }

        public static JavaScriptSerializer CreateSerializer()
        {
            JavaScriptSerializer ser = new JavaScriptSerializer();
            ser.MaxJsonLength = int.MaxValue;
            ser.RecursionLimit = 128;
            return ser;
        }
    }

    internal static class PatchEngine
    {
        public static InspectResult InspectDirectory(string dir)
        {
            InspectResult res = new InspectResult();
            res.Dir = (dir ?? "").Trim().Trim('"');
            if (string.IsNullOrEmpty(res.Dir) || !Directory.Exists(res.Dir))
            {
                res.Message = "请选择已解压的官方 dsh-pet 绿色包目录。";
                return res;
            }

            string resolvedDir = res.Dir;
            string asarPath = Path.Combine(resolvedDir, "resources", "app.asar");
            if (!File.Exists(asarPath))
            {
                // 许多用户解压后会多一层外层文件夹（如 dsh-pet-win-x64\dsh-pet-0.4.15-win-x64），自动向下探一层
                try
                {
                    string[] subs = Directory.GetDirectories(resolvedDir);
                    for (int i = 0; i < subs.Length; i++)
                    {
                        string subAsar = Path.Combine(subs[i], "resources", "app.asar");
                        if (File.Exists(subAsar))
                        {
                            resolvedDir = subs[i];
                            asarPath = subAsar;
                            break;
                        }
                    }
                }
                catch { }
            }
            res.Dir = resolvedDir;
            string exePath = Path.Combine(res.Dir, "dsh-pet.exe");
            string backupPath = Path.Combine(res.Dir, "resources", "app.asar.orig");
            res.ExePath = exePath;
            res.AsarPath = asarPath;
            res.BackupPath = backupPath;
            res.HasBackup = File.Exists(backupPath);
            if (res.HasBackup)
            {
                try
                {
                    AssertCleanOriginalBackup(backupPath);
                    res.BackupIsClean = true;
                }
                catch (Exception bex)
                {
                    res.BackupIsClean = false;
                    res.BackupError = bex.Message;
                }
            }

            if (!File.Exists(asarPath))
            {
                res.Message = "未找到 resources\\app.asar，请确认选择的是 dsh-pet.exe 所在的根目录。";
                return res;
            }

            try
            {
                byte[] pkgBytes = AsarCodec.ReadFileBytes(asarPath, "package.json");
                if (pkgBytes == null)
                {
                    res.Message = "app.asar 中缺少 package.json，不是有效的 dsh-pet 包。";
                    return res;
                }
                JavaScriptSerializer ser = AsarCodec.CreateSerializer();
                Dictionary<string, object> pkg = ser.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(pkgBytes));
                string name = pkg != null && pkg.ContainsKey("name") ? Convert.ToString(pkg["name"]) : "";
                string ver = pkg != null && pkg.ContainsKey("version") ? Convert.ToString(pkg["version"]) : "";
                string ext = pkg != null && pkg.ContainsKey("dshPetExtended") ? Convert.ToString(pkg["dshPetExtended"]) : "";

                if (!string.Equals(name, "dsh-pet", StringComparison.OrdinalIgnoreCase))
                {
                    res.Message = "该目录下的包名为 \"" + name + "\"，不是原版 dsh-pet。";
                    return res;
                }
                res.Version = ver;
                res.ExtendedVersion = ext;
                res.IsPatched = !string.IsNullOrEmpty(ext);
                res.IsRunning = IsPetRunningInDir(res.Dir);

                if (ver != Program.TARGET_UPSTREAM_VERSION)
                {
                    res.Message = "版本不匹配：检测到 dsh-pet " + ver + "，本补丁器仅适配原版 " + Program.TARGET_UPSTREAM_VERSION + "。";
                    return res;
                }

                res.IsValid = true;
                if (res.IsRunning)
                {
                    res.Message = "已识别 dsh-pet " + ver + "（检测到桌宠正在运行，请先从托盘「退出」后再打补丁）。";
                }
                else if (res.HasBackup && !res.BackupIsClean)
                {
                    res.Message = res.BackupError;
                }
                else if (res.IsPatched && !res.HasBackup)
                {
                    res.Message = "当前 app.asar 已打加强补丁（" + ext + "）但缺少官方原版备份 app.asar.orig，请重新解压一份官方原版后再操作。";
                }
                else if (res.IsPatched)
                {
                    res.Message = "已识别 dsh-pet " + ver + "（当前已安装加强补丁 " + ext + "，可更新或还原官方原版）。";
                }
                else
                {
                    res.Message = "已识别官方原版 dsh-pet " + ver + "，可以直接安装加强补丁。";
                }
                return res;
            }
            catch (Exception ex)
            {
                res.Message = "读取 app.asar 失败：" + ex.Message;
                return res;
            }
        }

        public static bool IsPetRunningInDir(string dir)
        {
            Process[] procs = null;
            try
            {
                string normDir = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
                procs = Process.GetProcessesByName("dsh-pet");
                for (int i = 0; i < procs.Length; i++)
                {
                    try
                    {
                        string path = procs[i].MainModule != null ? procs[i].MainModule.FileName : "";
                        if (!string.IsNullOrEmpty(path) && path.StartsWith(normDir, StringComparison.OrdinalIgnoreCase))
                            return true;
                    }
                    catch { }
                }
            }
            catch { }
            finally
            {
                if (procs != null)
                {
                    for (int i = 0; i < procs.Length; i++)
                    {
                        try { if (procs[i] != null) procs[i].Dispose(); } catch { }
                    }
                }
            }
            return false;
        }

        // app.asar.orig 只有在确实是未打补丁的官方原版时才配当备份/还原基线。
        // 已打补丁（带 dshPetExtended 标记）或版本不对的 .orig 一律拒绝使用，
        // 免得把加强版误存成“原版”、还原时还宣称已恢复官方原版。
        private static void AssertCleanOriginalBackup(string backupPath)
        {
            byte[] pkgBytes = AsarCodec.ReadFileBytes(backupPath, "package.json");
            if (pkgBytes == null)
                throw new InvalidOperationException("app.asar.orig 中缺少 package.json，不是有效的 dsh-pet 包，已拒绝用它作备份/还原基线。请重新解压一份官方 dsh-pet " + Program.TARGET_UPSTREAM_VERSION + " 绿色包再操作。");
            JavaScriptSerializer ser = AsarCodec.CreateSerializer();
            Dictionary<string, object> pkg = ser.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(pkgBytes));
            string name = pkg != null && pkg.ContainsKey("name") ? Convert.ToString(pkg["name"]) : "";
            string ver = pkg != null && pkg.ContainsKey("version") ? Convert.ToString(pkg["version"]) : "";
            string ext = pkg != null && pkg.ContainsKey("dshPetExtended") ? Convert.ToString(pkg["dshPetExtended"]) : "";
            if (!string.Equals(name, "dsh-pet", StringComparison.OrdinalIgnoreCase)
                || ver != Program.TARGET_UPSTREAM_VERSION
                || !string.IsNullOrEmpty(ext))
            {
                throw new InvalidOperationException(
                    "app.asar.orig 不是干净的官方原版（检测到 " + name + " " + ver
                    + (string.IsNullOrEmpty(ext) ? "" : "，已打加强补丁 " + ext)
                    + "），已拒绝用它作备份/还原基线。请重新解压一份官方 dsh-pet " + Program.TARGET_UPSTREAM_VERSION
                    + " 绿色包再操作，不要把已打补丁的 app.asar 改名成 app.asar.orig。");
            }
        }

        public static void ApplyPatch(string dir, bool createLanLauncher, bool createDesktopShortcut, Action<string> log)
        {
            InspectResult info = InspectDirectory(dir);
            if (!info.IsValid)
                throw new InvalidOperationException(info.Message);
            if (info.IsRunning)
                throw new InvalidOperationException("检测到该目录的 dsh-pet.exe 正在运行，请先在系统托盘右键「退出」桌宠后再试。");

            if (!File.Exists(info.BackupPath))
            {
                // 当前已经是加强版又没有备份时，绝不能把加强版存成“官方原版”备份。
                if (info.IsPatched)
                    throw new InvalidOperationException("当前 app.asar 已打加强补丁（" + info.ExtendedVersion + "）且没有 app.asar.orig 备份，已拒绝把加强版误存为官方原版。请重新解压一份官方 dsh-pet " + Program.TARGET_UPSTREAM_VERSION + " 绿色包，或把真正的官方原版 app.asar 放回后再打补丁。");
                log("1/5 首次安装：备份官方原版 resources\\app.asar → app.asar.orig …");
                File.Copy(info.AsarPath, info.BackupPath, false);
            }
            else
            {
                AssertCleanOriginalBackup(info.BackupPath);
                log("1/5 已有官方原版备份 app.asar.orig，基于干净原版覆盖更新 …");
            }

            log("2/5 读取原版 app.asar 目录树（保留全部动画素材与 bootstrap.mjs）…");
            long origDataStart;
            Dictionary<string, object> origHeader = AsarCodec.ReadHeader(info.BackupPath, out origDataStart);
            Dictionary<string, AsarFileEntry> fileMap = new Dictionary<string, AsarFileEntry>(StringComparer.Ordinal);
            HashSet<string> unpackedDirs = new HashSet<string>(StringComparer.Ordinal);
            AsarCodec.FlattenFiles(origHeader, "", fileMap, unpackedDirs);

            // Clean old lib/*.js and runtime/electron-helper/** (keep runtime/bootstrap.mjs & assets/**)
            List<string> toRemove = new List<string>();
            foreach (string k in fileMap.Keys)
            {
                if (k.StartsWith("lib/", StringComparison.Ordinal) && k.EndsWith(".js", StringComparison.OrdinalIgnoreCase))
                    toRemove.Add(k);
                else if (k.StartsWith("runtime/electron-helper/", StringComparison.Ordinal))
                    toRemove.Add(k);
            }
            for (int i = 0; i < toRemove.Count; i++) fileMap.Remove(toRemove[i]);

            log("3/5 载入内嵌加强补丁代码层（不含任何素材文件）…");
            int overlayCount = 0;
            string payloadMarker = Program.EXTENDED_MARKER;
            JavaScriptSerializer ser = AsarCodec.CreateSerializer();
            using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream(Program.PAYLOAD_RESOURCE_NAME))
            {
                if (resStream == null)
                    throw new InvalidOperationException("补丁器内嵌资源缺失：" + Program.PAYLOAD_RESOURCE_NAME);
                using (ZipArchive zip = new ZipArchive(resStream, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry ze in zip.Entries)
                    {
                        if (string.IsNullOrEmpty(ze.Name)) continue;
                        string rel = ze.FullName.Replace('\\', '/').TrimStart('/');
                        if (rel == "package.json")
                        {
                            try
                            {
                                using (MemoryStream pms = new MemoryStream())
                                {
                                    using (Stream zs = ze.Open()) zs.CopyTo(pms);
                                    Dictionary<string, object> metaPkg = ser.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(pms.ToArray()));
                                    if (metaPkg != null && metaPkg.ContainsKey("dshPetExtended"))
                                    {
                                        string m = Convert.ToString(metaPkg["dshPetExtended"]).Trim();
                                        if (!string.IsNullOrEmpty(m)) payloadMarker = m;
                                    }
                                }
                            }
                            catch { }
                            continue; // Preserve app.asar's main=runtime/bootstrap.mjs
                        }
                        using (MemoryStream ms = new MemoryStream())
                        {
                            using (Stream zs = ze.Open()) zs.CopyTo(ms);
                            AsarFileEntry fe = new AsarFileEntry();
                            fe.FromOriginal = false;
                            fe.NewBytes = ms.ToArray();
                            fe.Size = fe.NewBytes.Length;
                            fileMap[rel] = fe;
                            overlayCount++;
                        }
                    }
                }
            }

            // Stamp dshPetExtended marker in package.json while preserving original main=runtime/bootstrap.mjs
            byte[] origPkgBytes = AsarCodec.ReadFileBytes(info.BackupPath, "package.json");
            Dictionary<string, object> pkgObj = ser.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(origPkgBytes));
            pkgObj["dshPetExtended"] = payloadMarker;
            byte[] newPkgBytes = Encoding.UTF8.GetBytes(ser.Serialize(pkgObj));
            AsarFileEntry pkgEntry = new AsarFileEntry();
            pkgEntry.FromOriginal = false;
            pkgEntry.NewBytes = newPkgBytes;
            pkgEntry.Size = newPkgBytes.Length;
            fileMap["package.json"] = pkgEntry;

            log(string.Format("4/5 重新封装 resources\\app.asar（共写入 {0} 个加强代码文件，总条目 {1}）…", overlayCount, fileMap.Count));
            string tmpAsar = info.AsarPath + ".tmp";
            if (File.Exists(tmpAsar)) File.Delete(tmpAsar);
            try
            {
                AsarCodec.WriteArchive(info.BackupPath, origDataStart, fileMap, tmpAsar, unpackedDirs);
                // Sanity check the newly written archive header
                long verifyStart;
                AsarCodec.ReadHeader(tmpAsar, out verifyStart);
                byte[] checkPkg = AsarCodec.ReadFileBytes(tmpAsar, "package.json");
                if (checkPkg == null || !Encoding.UTF8.GetString(checkPkg).Contains(payloadMarker))
                    throw new InvalidDataException("新封装的 app.asar 校验失败");

                File.Copy(tmpAsar, info.AsarPath, true);
                File.Delete(tmpAsar);
            }
            catch
            {
                try { if (File.Exists(tmpAsar)) File.Delete(tmpAsar); } catch { }
                throw;
            }

            string lanCmd = Path.Combine(info.Dir, "启动桌宠-允许局域网桥接.cmd");
            if (createLanLauncher)
            {
                string cmdContent =
                    "@echo off\r\n" +
                    "chcp 65001 >nul\r\n" +
                    "rem 跨机连接 NAS / 局域网 DSH 桥插件时用此入口启动（对非本机请求强制校验令牌）\r\n" +
                    "set DSH_PET_HOST=0.0.0.0\r\n" +
                    "set DSH_PET_PORT=18755\r\n" +
                    "start \"\" \"%~dp0dsh-pet.exe\"\r\n";
                File.WriteAllText(lanCmd, cmdContent, new UTF8Encoding(false));
                log("    已生成局域网桥接启动脚本：启动桌宠-允许局域网桥接.cmd");
            }

            if (createDesktopShortcut)
            {
                try
                {
                    string iconPath = ExtractEmbeddedIcon(info.Dir);
                    string targetPath = (createLanLauncher && File.Exists(lanCmd)) ? lanCmd : info.ExePath;
                    string lnkPath = CreateDesktopShortcut(targetPath, info.Dir, iconPath, createLanLauncher);
                    log("    已创建桌面快捷方式：" + Path.GetFileName(lnkPath) + " → " + Path.GetFileName(targetPath));
                }
                catch (Exception ex)
                {
                    log("    [提示] 创建桌面快捷方式失败（不影响补丁本身）：" + ex.Message);
                }
            }

            log("5/5 安装完成！现在可以直接双击 dsh-pet.exe 或桌面快捷方式启动加强版桌宠（已自动备份原版，随时可还原）。");
        }

        private static string ExtractEmbeddedIcon(string targetDir)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(Program.ICON_RESOURCE_NAME))
            {
                if (s == null) return "";
                string outPath = Path.Combine(targetDir, Program.ICON_FILE_NAME);
                using (FileStream fs = File.Create(outPath))
                {
                    s.CopyTo(fs);
                }
                return outPath;
            }
        }

        private static string CreateDesktopShortcut(string targetPath, string workingDir, string iconPath, bool minimizeWindow)
        {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string lnkPath = Path.Combine(desktop, Program.SHORTCUT_NAME);
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) throw new InvalidOperationException("系统缺少 WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
            Type scType = shortcut.GetType();
            scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
            scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "dsh-pet 加强版 (" + Program.EXTENDED_MARKER + ")" });
            if (minimizeWindow)
                scType.InvokeMember("WindowStyle", BindingFlags.SetProperty, null, shortcut, new object[] { 7 });
            string iconLoc = (!string.IsNullOrEmpty(iconPath) && File.Exists(iconPath))
                ? (iconPath + ",0")
                : (Path.Combine(workingDir, "dsh-pet.exe") + ",0");
            scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconLoc });
            scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            return lnkPath;
        }

        private static void RemoveDesktopShortcutIfOwned(string workingDir, Action<string> log)
        {
            try
            {
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string lnkPath = Path.Combine(desktop, Program.SHORTCUT_NAME);
                if (!File.Exists(lnkPath)) return;
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null) return;
                object shell = Activator.CreateInstance(shellType);
                object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                string target = Convert.ToString(shortcut.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, shortcut, null)) ?? "";
                string normDir = Path.GetFullPath(workingDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                if (target.StartsWith(normDir, StringComparison.OrdinalIgnoreCase))
                {
                    File.Delete(lnkPath);
                    log("已清理桌面快捷方式：" + Program.SHORTCUT_NAME);
                }
            }
            catch { }
        }

        public static void RestoreOriginal(string dir, Action<string> log)
        {
            InspectResult info = InspectDirectory(dir);
            if (string.IsNullOrEmpty(info.AsarPath))
                throw new InvalidOperationException("请先选择有效的 dsh-pet 目录。");
            if (!File.Exists(info.BackupPath))
                throw new InvalidOperationException("未找到原版备份 resources\\app.asar.orig，无需或无法还原。");
            if (IsPetRunningInDir(info.Dir))
                throw new InvalidOperationException("检测到该目录的 dsh-pet.exe 正在运行，请先退出桌宠后再还原。");
            // 还原前先验备份本身；不干净就停手并保留 .orig，绝不删掉它再宣称还原成功。
            AssertCleanOriginalBackup(info.BackupPath);

            log("正在从 resources\\app.asar.orig 还原官方原版 …");
            File.Copy(info.BackupPath, info.AsarPath, true);
            File.Delete(info.BackupPath);
            RemoveDesktopShortcutIfOwned(info.Dir, log);
            string lanCmd = Path.Combine(info.Dir, "启动桌宠-允许局域网桥接.cmd");
            if (File.Exists(lanCmd))
            {
                try
                {
                    File.Delete(lanCmd);
                    log("已清理附加脚本：启动桌宠-允许局域网桥接.cmd");
                }
                catch { }
            }
            string iconFile = Path.Combine(info.Dir, Program.ICON_FILE_NAME);
            if (File.Exists(iconFile))
            {
                try
                {
                    File.Delete(iconFile);
                    log("已清理附加图标：" + Program.ICON_FILE_NAME);
                }
                catch { }
            }
            log("还原完成！已恢复为官方原版 dsh-pet。");
        }
    }

    internal sealed class MainForm : Form
    {
        private TextBox txtDir;
        private Button btnBrowse;
        private Label lblStatus;
        private CheckBox chkLanLauncher;
        private CheckBox chkDesktopShortcut;
        private Button btnApply;
        private Button btnRestore;
        private Button btnLaunch;
        private ProgressBar progressBar;
        private TextBox txtLog;
        private bool busy;

        public MainForm()
        {
            Text = "dsh-pet-extended 加强补丁安装器 (" + Program.EXTENDED_MARKER + " · 适配原版 dsh-pet " + Program.TARGET_UPSTREAM_VERSION + ")";
            ClientSize = new Size(720, 568);
            MinimumSize = new Size(700, 540);
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9.5f);
            BackColor = Color.FromArgb(248, 249, 252);
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

            BuildUi();
            TryAutoDetectDir();
        }

        private void BuildUi()
        {
            int contentWidth = ClientSize.Width - 36;

            Panel header = new Panel();
            header.Dock = DockStyle.Top;
            header.Size = new Size(ClientSize.Width, 134);
            header.BackColor = Color.White;

            Label title = new Label();
            title.Text = "dsh-pet-extended 加强补丁安装器";
            title.Font = new Font("Microsoft YaHei UI", 13.5f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(24, 34, 52);
            title.AutoSize = true;
            title.Location = new Point(18, 14);
            header.Controls.Add(title);

            Label sub = new Label();
            sub.Text =
                "【仅适配官方独立版绿色包 dsh-pet 0.4.15，不兼容 DSH 插件版（含网页端与桌面应用内插件模式）】\r\n" +
                "仅覆盖纯代码层、不改动原版动画素材；首次安装自动备份 app.asar.orig，随时可一键还原官方原版。";
            sub.ForeColor = Color.FromArgb(88, 100, 118);
            sub.AutoSize = false;
            sub.Size = new Size(contentWidth, 42);
            sub.Location = new Point(18, 46);
            sub.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            header.Controls.Add(sub);

            FlowLayoutPanel links = new FlowLayoutPanel();
            links.Location = new Point(15, 96);
            links.Size = new Size(contentWidth, 28);
            links.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            links.Controls.Add(MakeLink("① 官方原版绿色包下载", "https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15"));
            links.Controls.Add(MakeLink("② 加强补丁仓库 (dsh-pet-extended)", "https://github.com/qingtianes/dsh-pet-extended"));
            links.Controls.Add(MakeLink("③ DSH 桥插件 (dsh-pet-ext-bridge)", "https://github.com/qingtianes/dsh-pet-ext-bridge"));
            header.Controls.Add(links);

            Panel divider = new Panel();
            divider.Dock = DockStyle.Top;
            divider.Height = 1;
            divider.BackColor = Color.FromArgb(225, 230, 238);

            Panel body = new Panel();
            body.Size = new Size(ClientSize.Width, ClientSize.Height - header.Height - divider.Height);
            body.Dock = DockStyle.Fill;

            Label lblDir = new Label();
            lblDir.Text = "请选择已解压的官方 dsh-pet 0.4.15 绿色包目录（包含 dsh-pet.exe，或外层解压目录）：";
            lblDir.AutoSize = true;
            lblDir.Location = new Point(18, 14);
            body.Controls.Add(lblDir);

            txtDir = new TextBox();
            txtDir.Location = new Point(18, 40);
            txtDir.Size = new Size(contentWidth - 114, 28);
            txtDir.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            txtDir.TextChanged += delegate { RefreshStatus(); };
            body.Controls.Add(txtDir);

            btnBrowse = new Button();
            btnBrowse.Text = "选择目录…";
            btnBrowse.Location = new Point(18 + contentWidth - 104, 38);
            btnBrowse.Size = new Size(104, 30);
            btnBrowse.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            btnBrowse.Click += OnBrowseClick;
            body.Controls.Add(btnBrowse);

            lblStatus = new Label();
            lblStatus.Location = new Point(18, 76);
            lblStatus.Size = new Size(contentWidth, 30);
            lblStatus.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            lblStatus.ForeColor = Color.FromArgb(90, 102, 120);
            lblStatus.Text = "请选择已解压的官方 dsh-pet 0.4.15 目录。";
            body.Controls.Add(lblStatus);

            chkLanLauncher = new CheckBox();
            chkLanLauncher.Text = "同时生成「启动桌宠-允许局域网桥接.cmd」（DSH 跑在 NAS / 另一台机器时勾选，默认仅本机）";
            chkLanLauncher.Location = new Point(18, 110);
            chkLanLauncher.Size = new Size(contentWidth, 24);
            chkLanLauncher.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            chkLanLauncher.Checked = false;
            body.Controls.Add(chkLanLauncher);

            chkDesktopShortcut = new CheckBox();
            chkDesktopShortcut.Text = "在桌面创建「dsh-pet 加强版」快捷方式（跨机勾选时自动指向局域网启动脚本，还原时自动清理）";
            chkDesktopShortcut.Location = new Point(18, 136);
            chkDesktopShortcut.Size = new Size(contentWidth, 24);
            chkDesktopShortcut.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            chkDesktopShortcut.Checked = true;
            body.Controls.Add(chkDesktopShortcut);

            btnApply = new Button();
            btnApply.Text = "安装 / 更新加强补丁";
            btnApply.Location = new Point(18, 170);
            btnApply.Size = new Size(188, 36);
            btnApply.BackColor = Color.FromArgb(37, 99, 235);
            btnApply.ForeColor = Color.White;
            btnApply.FlatStyle = FlatStyle.Flat;
            btnApply.FlatAppearance.BorderSize = 0;
            btnApply.Enabled = false;
            btnApply.Click += OnApplyClick;
            body.Controls.Add(btnApply);

            btnRestore = new Button();
            btnRestore.Text = "还原官方原版";
            btnRestore.Location = new Point(218, 170);
            btnRestore.Size = new Size(134, 36);
            btnRestore.Enabled = false;
            btnRestore.Click += OnRestoreClick;
            body.Controls.Add(btnRestore);

            btnLaunch = new Button();
            btnLaunch.Text = "启动桌宠";
            btnLaunch.Location = new Point(364, 170);
            btnLaunch.Size = new Size(112, 36);
            btnLaunch.Enabled = false;
            btnLaunch.Click += OnLaunchClick;
            body.Controls.Add(btnLaunch);

            progressBar = new ProgressBar();
            progressBar.Location = new Point(18, 218);
            progressBar.Size = new Size(contentWidth, 14);
            progressBar.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            progressBar.Style = ProgressBarStyle.Continuous;
            body.Controls.Add(progressBar);

            txtLog = new TextBox();
            txtLog.Location = new Point(18, 242);
            txtLog.Size = new Size(contentWidth, body.Height - 258);
            txtLog.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
            txtLog.Multiline = true;
            txtLog.ReadOnly = true;
            txtLog.ScrollBars = ScrollBars.Vertical;
            txtLog.BackColor = Color.White;
            txtLog.Font = new Font("Consolas", 9f);
            txtLog.Text = "就绪。步骤：1) 下载并解压原版 dsh-pet-win-x64.zip (0.4.15)  2) 选择该目录  3) 点「安装 / 更新加强补丁」。\r\n";
            body.Controls.Add(txtLog);

            Controls.Add(body);
            Controls.Add(divider);
            Controls.Add(header);
        }

        private LinkLabel MakeLink(string text, string url)
        {
            LinkLabel link = new LinkLabel();
            link.Text = text;
            link.AutoSize = true;
            link.Margin = new Padding(0, 0, 16, 0);
            link.LinkColor = Color.FromArgb(37, 99, 235);
            link.LinkClicked += delegate
            {
                try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
            };
            return link;
        }

        private void TryAutoDetectDir()
        {
            string here = Path.GetDirectoryName(Application.ExecutablePath) ?? "";
            InspectResult probe = PatchEngine.InspectDirectory(here);
            if (probe.IsValid)
            {
                txtDir.Text = probe.Dir;
                return;
            }
            string[] candidates = new string[]
            {
                Path.Combine(here, "dsh-pet-" + Program.TARGET_UPSTREAM_VERSION + "-win-x64"),
                Path.Combine(here, "dsh-pet-win-x64"),
                Path.Combine(here, "win-unpacked")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                InspectResult sub = PatchEngine.InspectDirectory(candidates[i]);
                if (sub.IsValid)
                {
                    txtDir.Text = sub.Dir;
                    return;
                }
            }
            RefreshStatus();
        }

        private void OnBrowseClick(object sender, EventArgs e)
        {
            using (FolderBrowserDialog dlg = new FolderBrowserDialog())
            {
                dlg.Description = "选择解压后的官方 dsh-pet 绿色包根目录（包含 dsh-pet.exe）";
                if (Directory.Exists(txtDir.Text)) dlg.SelectedPath = txtDir.Text;
                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    txtDir.Text = dlg.SelectedPath;
                }
            }
        }

        private void RefreshStatus()
        {
            if (busy) return;
            InspectResult info = PatchEngine.InspectDirectory(txtDir.Text);
            lblStatus.Text = info.Message;
            bool backupBad = info.HasBackup && !info.BackupIsClean;
            bool patchedNoBackup = info.IsPatched && !info.HasBackup;
            if (!info.IsValid || backupBad || patchedNoBackup)
            {
                lblStatus.ForeColor = string.IsNullOrWhiteSpace(txtDir.Text) ? Color.FromArgb(90, 102, 120) : Color.FromArgb(185, 28, 28);
            }
            else if (info.IsRunning)
            {
                lblStatus.ForeColor = Color.FromArgb(180, 83, 9);
            }
            else
            {
                lblStatus.ForeColor = Color.FromArgb(21, 128, 61);
            }
            btnApply.Enabled = info.IsValid && !info.IsRunning && !backupBad && !patchedNoBackup;
            btnRestore.Enabled = info.HasBackup && info.BackupIsClean && !info.IsRunning;
            btnLaunch.Enabled = !string.IsNullOrEmpty(info.ExePath) && File.Exists(info.ExePath);
        }

        private void AppendLog(string line)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action<string>(AppendLog), line);
                return;
            }
            txtLog.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + line + "\r\n");
        }

        private void SetBusy(bool value)
        {
            busy = value;
            txtDir.Enabled = !value;
            btnBrowse.Enabled = !value;
            chkLanLauncher.Enabled = !value;
            chkDesktopShortcut.Enabled = !value;
            btnApply.Enabled = !value;
            btnRestore.Enabled = !value;
            btnLaunch.Enabled = !value;
            progressBar.Style = value ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
            progressBar.Value = value ? 30 : 0;
        }

        private void OnApplyClick(object sender, EventArgs e)
        {
            string dir = txtDir.Text;
            bool lan = chkLanLauncher.Checked;
            bool shortcut = chkDesktopShortcut.Checked;
            SetBusy(true);
            Task.Run(delegate
            {
                try
                {
                    PatchEngine.ApplyPatch(dir, lan, shortcut, AppendLog);
                    BeginInvoke(new Action(delegate
                    {
                        SetBusy(false);
                        progressBar.Value = 100;
                        RefreshStatus();
                        MessageBox.Show(this,
                            "加强补丁安装成功！\r\n\r\n现在可以点击「启动桌宠」，右键桌宠 →「打开 AI 设置」→「连接 DSH 桥插件」即可开始配对。",
                            "安装成功", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }));
                }
                catch (Exception ex)
                {
                    AppendLog("失败：" + ex.Message);
                    BeginInvoke(new Action(delegate
                    {
                        SetBusy(false);
                        RefreshStatus();
                        MessageBox.Show(this, ex.Message, "安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            });
        }

        private void OnRestoreClick(object sender, EventArgs e)
        {
            string dir = txtDir.Text;
            if (MessageBox.Show(this, "确定将此目录还原为官方原版 dsh-pet 吗？\r\n（不会删除你的个人配置和记忆文件。）",
                "确认还原", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                return;

            SetBusy(true);
            Task.Run(delegate
            {
                try
                {
                    PatchEngine.RestoreOriginal(dir, AppendLog);
                    BeginInvoke(new Action(delegate
                    {
                        SetBusy(false);
                        progressBar.Value = 100;
                        RefreshStatus();
                        MessageBox.Show(this, "已成功还原为官方原版 dsh-pet。", "还原成功", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }));
                }
                catch (Exception ex)
                {
                    AppendLog("还原失败：" + ex.Message);
                    BeginInvoke(new Action(delegate
                    {
                        SetBusy(false);
                        RefreshStatus();
                        MessageBox.Show(this, ex.Message, "还原失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    }));
                }
            });
        }

        private void OnLaunchClick(object sender, EventArgs e)
        {
            InspectResult info = PatchEngine.InspectDirectory(txtDir.Text);
            if (File.Exists(info.ExePath))
            {
                string lanCmd = Path.Combine(info.Dir, "启动桌宠-允许局域网桥接.cmd");
                string target = (chkLanLauncher.Checked && File.Exists(lanCmd)) ? lanCmd : info.ExePath;
                Process.Start(new ProcessStartInfo(target) { WorkingDirectory = info.Dir, UseShellExecute = true });
                AppendLog("已启动：" + Path.GetFileName(target));
            }
        }
    }
}
