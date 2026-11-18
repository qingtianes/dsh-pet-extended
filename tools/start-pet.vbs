' 大肥鱼桌宠（补丁版）启动器：隐藏控制台运行 start-pet.cmd（查端口+启动，不双开）。
Option Explicit
Dim sh
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "E:\DHS\dafeiyu-pet-047\tools"
sh.Run "cmd /c ""E:\DHS\dafeiyu-pet-047\tools\start-pet.cmd""", 0, False
WScript.Quit 0
