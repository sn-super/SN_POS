Unicode True
Name "SN Super Mart POS"
OutFile "SN-POS-Setup.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\SN-Super-Mart-POS"
SetCompressor zlib
ShowInstDetails show
LicenseData "READ-ME.txt"
Page license
Page instfiles
Section "Register"
 SetOutPath "$INSTDIR"
 File /oname=SN-POS.exe "runtime/electron.exe"
 File /r /x electron.exe "runtime/*"
 SetOutPath "$INSTDIR\resources\app"
 File /r "stage/*"
 SetOutPath "$INSTDIR"
 CreateShortCut "$DESKTOP\SN Super Mart POS.lnk" "$INSTDIR\SN-POS.exe"
 CreateShortCut "$SMPROGRAMS\SN Super Mart POS.lnk" "$INSTDIR\SN-POS.exe"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd
Section "Uninstall"
 Delete "$DESKTOP\SN Super Mart POS.lnk"
 Delete "$SMPROGRAMS\SN Super Mart POS.lnk"
 RMDir /r "$INSTDIR\resources\app"
 RMDir /r "$INSTDIR\locales"
 Delete "$INSTDIR\SN-POS.exe"
 Delete "$INSTDIR\Uninstall.exe"
SectionEnd
