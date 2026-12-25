' 大肥鱼桌宠（补丁版）启动器：隐藏控制台运行 start-pet.cmd（查端口+启动，不双开）。
Option Explicit
Dim fso, sh, scriptDir
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = scriptDir
sh.Run "cmd /c """ & scriptDir & "\start-pet.cmd""", 0, False
WScript.Quit 0
