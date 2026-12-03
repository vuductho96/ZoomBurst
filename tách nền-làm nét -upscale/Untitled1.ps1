# GIF Sprite CPU V3 - Magenta Studio - Windows PowerShell 5.1
param(
    [string]$InputFile,
    [string]$InputFolder,
    [string]$OutputDir,
    [ValidateRange(5,150)][int]$Tolerance=48,
    [ValidateRange(1,60)][int]$Softness=18,
    [ValidateRange(1,4)][int]$Scale=2,
    [ValidateRange(0,200)][int]$Sharpen=85,
    [ValidateRange(0,100)][int]$Denoise=25,
    [ValidateRange(0,80)][int]$HoleTolerance=24,
    [ValidateRange(1,10000)][int]$MinFragmentArea=8,
    [ValidateRange(0,1000)][int]$NearFragment=18,
    [ValidateRange(1,5)][int]$EdgeRadius=3,
    [ValidateRange(0,100)][int]$Padding=12,
    [switch]$AutoColor,
    [switch]$KeepFragments,
    [switch]$KeepShadow,
    [ValidateRange(0,100)][int]$TrimBottom=0,
    [switch]$CheckOnly,
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'
if ($PSCommandPath) {
    if ((Get-Content -LiteralPath $PSCommandPath -Tail 1) -ne '# END GIF_SPRITE_CPU_V3') { throw 'Incomplete script. Extract the original ZIP.' }
}
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1 (powershell.exe), not pwsh.' }
Add-Type -AssemblyName System.Drawing
$builder = New-Object System.Text.StringBuilder
[void]$builder.Append('dXNpbmcgU3lzdGVtOwp1c2luZyBTeXN0ZW0uRHJhd2luZzsKdXNpbmcgU3lzdGVtLkRyYXdpbmcuSW1hZ2luZzsKdXNpbmcgU3lzdGVtLkRyYXdpbmcuRHJhd2luZzJEOwp1c2luZyBTeXN0ZW0uUnVudGltZS5J')
[void]$builder.Append('bnRlcm9wU2VydmljZXM7CnVzaW5nIFN5c3RlbS5Db2xsZWN0aW9ucy5HZW5lcmljOwpwdWJsaWMgc3RhdGljIGNsYXNzIFNwcml0ZUNQVV9WMyB7CiBzdGF0aWMgYnl0ZSBCKGRvdWJsZSB2KXtyZXR1cm4gKGJ5')
[void]$builder.Append('dGUpTWF0aC5NYXgoMCxNYXRoLk1pbigyNTUsTWF0aC5Sb3VuZCh2KSkpO30KIHN0YXRpYyBieXRlW10gUmVhZChCaXRtYXAgYil7dmFyIHI9bmV3IFJlY3RhbmdsZSgwLDAsYi5XaWR0aCxiLkhlaWdodCk7dmFy')
[void]$builder.Append('IGQ9Yi5Mb2NrQml0cyhyLEltYWdlTG9ja01vZGUuUmVhZE9ubHksUGl4ZWxGb3JtYXQuRm9ybWF0MzJicHBBcmdiKTt0cnl7Ynl0ZVtdIGE9bmV3IGJ5dGVbYi5XaWR0aCpiLkhlaWdodCo0XTtmb3IoaW50IHk9')
[void]$builder.Append('MDt5PGIuSGVpZ2h0O3krKylNYXJzaGFsLkNvcHkoSW50UHRyLkFkZChkLlNjYW4wLHkqZC5TdHJpZGUpLGEseSpiLldpZHRoKjQsYi5XaWR0aCo0KTtyZXR1cm4gYTt9ZmluYWxseXtiLlVubG9ja0JpdHMoZCk7')
[void]$builder.Append('fX0KIHN0YXRpYyBCaXRtYXAgV3JpdGUoYnl0ZVtdIGEsaW50IHcsaW50IGgpe3ZhciBiPW5ldyBCaXRtYXAodyxoLFBpeGVsRm9ybWF0LkZvcm1hdDMyYnBwQXJnYik7dmFyIGQ9Yi5Mb2NrQml0cyhuZXcgUmVj')
[void]$builder.Append('dGFuZ2xlKDAsMCx3LGgpLEltYWdlTG9ja01vZGUuV3JpdGVPbmx5LFBpeGVsRm9ybWF0LkZvcm1hdDMyYnBwQXJnYik7dHJ5e2ZvcihpbnQgeT0wO3k8aDt5KyspTWFyc2hhbC5Db3B5KGEseSp3KjQsSW50UHRy')
[void]$builder.Append('LkFkZChkLlNjYW4wLHkqZC5TdHJpZGUpLHcqNCk7fWZpbmFsbHl7Yi5VbmxvY2tCaXRzKGQpO31yZXR1cm4gYjt9CiBzdGF0aWMgZG91YmxlIERpc3QoYnl0ZVtdIGEsaW50IGksaW50W10gYyl7ZG91YmxlIHg9')
[void]$builder.Append('YVtpXS1jWzBdLHk9YVtpKzFdLWNbMV0sej1hW2krMl0tY1syXTtyZXR1cm4gTWF0aC5TcXJ0KHgqeCt5Knkreip6KTt9CiBzdGF0aWMgdm9pZCBDbGVhcihieXRlW10gYSxpbnQgcCl7aW50IGk9cCo0O2FbaV09')
[void]$builder.Append('YVtpKzFdPWFbaSsyXT1hW2krM109MDt9CiBzdGF0aWMgdm9pZCBNYWluQ29tcG9uZW50KGJ5dGVbXSBhLGludCB3LGludCBoLGludCBtaW5BcmVhLGludCBuZWFyKXsKICBpbnQgbj13Kmg7IGludFtdIGxhYmVs')
[void]$builder.Append('cz1uZXcgaW50W25dLCBxPW5ldyBpbnRbbl07IHZhciBjb21wcz1uZXcgTGlzdDxpbnRbXT4oKTsgY29tcHMuQWRkKG5ldyBpbnRbNV0pO2ludCBsYWJlbD0wLGJlc3Q9MCxiZXN0U2l6ZT0wOwogIGZvcihpbnQg')
[void]$builder.Append('cD0wO3A8bjtwKyspewogICBpZihsYWJlbHNbcF0hPTAgfHwgYVtwKjQrM108PTgpY29udGludWU7CiAgIGxhYmVsKys7IGludCBoZWFkPTAsdGFpbD0xOyBxWzBdPXA7bGFiZWxzW3BdPWxhYmVsO2ludCBsPXcs')
[void]$builder.Append('cj0wLHQ9aCxiPTA7CiAgIHdoaWxlKGhlYWQ8dGFpbCl7aW50IHY9cVtoZWFkKytdLHg9diV3LHk9di93O2w9TWF0aC5NaW4obCx4KTtyPU1hdGguTWF4KHIseCk7dD1NYXRoLk1pbih0LHkpO2I9TWF0aC5NYXgo')
[void]$builder.Append('Yix5KTsKICAgIGZvcihpbnQgZHk9LTE7ZHk8PTE7ZHkrKylmb3IoaW50IGR4PS0xO2R4PD0xO2R4KyspewogICAgIGludCB4eD14K2R4LHl5PXkrZHk7aWYoeHg8MHx8eHg+PXd8fHl5PDB8fHl5Pj1oKWNvbnRp')
[void]$builder.Append('bnVlO2ludCB6PXl5KncreHg7CiAgICAgaWYobGFiZWxzW3pdPT0wICYmIGFbeio0KzNdPjgpe2xhYmVsc1t6XT1sYWJlbDtxW3RhaWwrK109ejt9CiAgICB9CiAgIH0KICAgY29tcHMuQWRkKG5ldyBpbnRbXXt0')
[void]$builder.Append('YWlsLGwsdCxyLGJ9KTsgaWYodGFpbD5iZXN0U2l6ZSl7YmVzdFNpemU9dGFpbDtiZXN0PWxhYmVsO30KICB9CiAgaWYoYmVzdD09MClyZXR1cm47Ym9vbFtdIGtlZXA9bmV3IGJvb2xbbGFiZWwrMV07a2VlcFti')
[void]$builder.Append('ZXN0XT10cnVlO2ludFtdIG09Y29tcHNbYmVzdF07CiAgZm9yKGludCBrPTE7azw9bGFiZWw7aysrKXtpZihrPT1iZXN0KWNvbnRpbnVlO2ludFtdIGM9Y29tcHNba107aW50IGR4PU1hdGguTWF4KDAsTWF0aC5N')
[void]$builder.Append('YXgobVsxXS1jWzNdLGNbMV0tbVszXSkpO2ludCBkeT1NYXRoLk1heCgwLE1hdGguTWF4KG1bMl0tY1s0XSxjWzJdLW1bNF0pKTtrZWVwW2tdPWNbMF0+PW1pbkFyZWEgJiYgZHgqZHgrZHkqZHk8PW5lYXIqbmVh')
[void]$builder.Append('cjt9CiAgZm9yKGludCBwPTA7cDxuO3ArKylpZigha2VlcFtsYWJlbHNbcF1dKUNsZWFyKGEscCk7CiB9CiBzdGF0aWMgdm9pZCBSZW1vdmVTaGFkb3coYnl0ZVtdIGEsaW50IHcsaW50IGgpewogIGludCBsPXcs')
[void]$builder.Append('cj0tMSx0PWgsYj0tMTtpbnRbXSByb3c9bmV3IGludFtoXTsKICBmb3IoaW50IHk9MDt5PGg7eSsrKWZvcihpbnQgeD0wO3g8dzt4KyspaWYoYVsoeSp3K3gpKjQrM10+NjMpe3Jvd1t5XSsrO2w9TWF0aC5NaW4o')
[void]$builder.Append('bCx4KTtyPU1hdGguTWF4KHIseCk7dD1NYXRoLk1pbih0LHkpO2I9TWF0aC5NYXgoYix5KTt9CiAgaWYocjxsfHxiLXQ8MjQpcmV0dXJuOyBpbnQgaGg9Yi10KzEsd3c9ci1sKzE7CiAgLy8gTG9vayBmb3IgYSBz')
[void]$builder.Append('dWRkZW4sIHN1c3RhaW5lZCB3aWRlbmluZyBpbiB0aGUgYm90dG9tIDEyJSBvZiB0aGUgc3ByaXRlLgogIC8vIE9ubHkgdHJpbSBpZiBhIGJyb2FkIGhvcml6b250YWwgc2hhZG93IGlzIGRldGVjdGVkLgogIGZv')
[void]$builder.Append('cihpbnQgeT1NYXRoLk1heCh0KzYsYi0oaW50KU1hdGguUm91bmQoaGgqLjEyKSk7eTxiLTI7eSsrKXsKICAgZG91YmxlIGJhc2VsaW5lPTA7Zm9yKGludCBqPXktNjtqPHk7aisrKWJhc2VsaW5lKz1yb3dbal0v')
[void]$builder.Append('Ni4wOwogICBpbnQgcGVhaz0wO2ZvcihpbnQgaj15O2o8PWI7aisrKXBlYWs9TWF0aC5NYXgocGVhayxyb3dbal0pOwogICBpZihiYXNlbGluZTw9d3cqLjA2IHx8IHJvd1t5XTxiYXNlbGluZSoxLjUgfHwgcGVh')
[void]$builder.Append('azxiYXNlbGluZSoyLjQpY29udGludWU7CiAgIGJvb2xbXSBzdXBwb3J0PW5ldyBib29sW3ddLGtlZXA9bmV3IGJvb2xbd107CiAgIGZvcihpbnQgeD1sO3g8PXI7eCsrKXtpbnQgaGl0cz0wO2ZvcihpbnQgaj15')
[void]$builder.Append('LTY7ajx5O2orKylpZihhWyhqKncreCkqNCszXT42MyloaXRzKys7c3VwcG9ydFt4XT1oaXRzPj00O30KICAgaW50IG1pblJ1bj1NYXRoLk1heCgzLChpbnQpTWF0aC5Sb3VuZCh3dyouMDM1KSk7aW50IHBhZD1N')
[void]$builder.Append('YXRoLk1heCgyLChpbnQpTWF0aC5Sb3VuZCh3dyouMDE2KSk7CiAgIGZvcihpbnQgeD1sO3g8PXI7KXtpZighc3VwcG9ydFt4XSl7eCsrO2NvbnRpbnVlO31pbnQgc3RhcnQ9eDt3aGlsZSh4PD1yJiZzdXBwb3J0')
[void]$builder.Append('W3hdKXgrKzsKICAgIGlmKHgtc3RhcnQ+PW1pblJ1bilmb3IoaW50IGo9TWF0aC5NYXgoMCxzdGFydC1wYWQpO2o8TWF0aC5NaW4odyx4K3BhZCk7aisrKWtlZXBbal09dHJ1ZTsKICAgfQogICBpZihBcnJheS5J')
[void]$builder.Append('bmRleE9mKGtlZXAsdHJ1ZSk8MClyZXR1cm47CiAgIGludCBlbmQ9eStNYXRoLk1heCg0LChpbnQpTWF0aC5Sb3VuZChoaCouMDI0KSk7CiAgIGZvcihpbnQgeXk9eTt5eTw9Yjt5eSsrKWZvcihpbnQgeD0wO3g8')
[void]$builder.Append('dzt4KyspaWYoeXk+PWVuZHx8IWtlZXBbeF0pQ2xlYXIoYSx5eSp3K3gpOwogICByZXR1cm47CiAgfQogfQogc3RhdGljIGRvdWJsZSBDbGFtcChkb3VibGUgeCxkb3VibGUgbG8sZG91YmxlIGhpKXtyZXR1cm4g')
[void]$builder.Append('TWF0aC5NYXgobG8sTWF0aC5NaW4oaGkseCkpO30KIHN0YXRpYyB2b2lkIFB1c2goaW50IHAsYm9vbFtdIHNlZW4saW50W10gcSxyZWYgaW50IHRhaWwsZG91YmxlW10gZGlzdCxkb3VibGUgbGltaXQpe2lmKCFz')
[void]$builder.Append('ZWVuW3BdJiZkaXN0W3BdPD1saW1pdCl7c2VlbltwXT10cnVlO3FbdGFpbCsrXT1wO319CiBzdGF0aWMgaW50IE1lZGlhbihMaXN0PGludD4gcyl7cy5Tb3J0KCk7cmV0dXJuIHNbcy5Db3VudC8yXTt9CiBwdWJs')
[void]$builder.Append('aWMgc3RhdGljIEJpdG1hcCBLZXkoQml0bWFwIGIsaW50IHRvbCxpbnQgc29mdCxpbnQgaG9sZSxib29sIGtlZXBGcmFnbWVudHMsYm9vbCBrZWVwU2hhZG93LGludCB0cmltQm90dG9tLGludCBtaW5BcmVhLGlu')
[void]$builder.Append('dCBuZWFyLGludCBlZGdlUmFkaXVzLGJvb2wgZm9yY2VNYWdlbnRhKXsKICBpbnQgdz1iLldpZHRoLGg9Yi5IZWlnaHQsbj13Kmg7Ynl0ZVtdIGE9UmVhZChiKTtpbnRbXSBiZz1uZXcgaW50WzNdOwogIHZhciBz')
[void]$builder.Append('YW1wbGVzPW5ldyBMaXN0PGludD5bXSB7bmV3IExpc3Q8aW50PigpLG5ldyBMaXN0PGludD4oKSxuZXcgTGlzdDxpbnQ+KCl9O3ZhciBlZGdlPW5ldyBMaXN0PGludD4oKTtpbnQgdHJhbnNwYXJlbnQ9MCx0b3Rh')
[void]$builder.Append('bD0wOwogIGludCBzdGVwPU1hdGguTWF4KDEsTWF0aC5NaW4odyxoKS8xNjApO2ludCBiYW5kPU1hdGguTWF4KDEsTWF0aC5NaW4oNSxNYXRoLk1pbih3LGgpLzQpKTsKICBmb3IoaW50IHk9MDt5PGg7eSs9c3Rl')
[void]$builder.Append('cClmb3IoaW50IHg9MDt4PHc7eCs9c3RlcClpZih4PGJhbmR8fHg+PXctYmFuZHx8eTxiYW5kfHx5Pj1oLWJhbmQpe2ludCBpPSh5KncreCkqNDt0b3RhbCsrO2lmKGFbaSszXTwzMil7dHJhbnNwYXJlbnQrKztj')
[void]$builder.Append('b250aW51ZTt9aWYoYVtpKzNdPDIwMCljb250aW51ZTtlZGdlLkFkZChpKTt9CiAgaWYoZWRnZS5Db3VudD4wICYmIHRyYW5zcGFyZW50PHRvdGFsKi42KXsKICAgZm9yZWFjaChpbnQgaSBpbiBlZGdlKXtpZihm')
[void]$builder.Append('b3JjZU1hZ2VudGEgJiYgIShhW2krMl0+YVtpKzFdKzIwICYmIGFbaV0+YVtpKzFdKzEyKSljb250aW51ZTtmb3IoaW50IGM9MDtjPDM7YysrKXNhbXBsZXNbY10uQWRkKGFbaStjXSk7fQogICBpZihzYW1wbGVz')
[void]$builder.Append('WzBdLkNvdW50PT0wKXRocm93IG5ldyBJbnZhbGlkT3BlcmF0aW9uRXhjZXB0aW9uKCJObyBtYWdlbnRhIGJvcmRlciBkZXRlY3RlZC4gVXNlIC1BdXRvQ29sb3IgZm9yIG90aGVyIGJhY2tncm91bmRzLiIpOwog')
[void]$builder.Append('ICBmb3IoaW50IGM9MDtjPDM7YysrKWJnW2NdPU1lZGlhbihzYW1wbGVzW2NdKTsKICAgLy8gUm9idXN0IG5vaXNlIGVzdGltYXRlIGZyb20gYWN0dWFsIGJvcmRlciwgbm90IHRoZSBpZGVhbCBSR0IoMjU1LDAs')
[void]$builder.Append('MjU1KS4KICAgdmFyIG5vaXNlPW5ldyBMaXN0PGRvdWJsZT4oKTtmb3JlYWNoKGludCBpIGluIGVkZ2Upbm9pc2UuQWRkKERpc3QoYSxpLGJnKSk7bm9pc2UuU29ydCgpO2RvdWJsZSBqaXR0ZXI9TWF0aC5NaW4o')
[void]$builder.Append('MjAsbm9pc2VbKGludCkoKG5vaXNlLkNvdW50LTEpKi43NSldKTsKICAgZG91YmxlIG91dGVyPXRvbCtNYXRoLk1pbigxMixqaXR0ZXIqLjUpLGlubmVyPWhvbGUrTWF0aC5NaW4oMTAsaml0dGVyKi41KTsKICAg')
[void]$builder.Append('ZG91YmxlW10gZGlzdD1uZXcgZG91YmxlW25dO2ZvcihpbnQgcD0wO3A8bjtwKyspZGlzdFtwXT1hW3AqNCszXT09MD8wOkRpc3QoYSxwKjQsYmcpOwogICBib29sW10gc2Vlbj1uZXcgYm9vbFtuXTtpbnRbXSBx')
[void]$builder.Append('PW5ldyBpbnRbbl07aW50IGhlYWQ9MCx0YWlsPTA7CiAgIGZvcihpbnQgeD0wO3g8dzt4Kyspe1B1c2goeCxzZWVuLHEscmVmIHRhaWwsZGlzdCxvdXRlcitzb2Z0KTtQdXNoKChoLTEpKncreCxzZWVuLHEscmVm')
[void]$builder.Append('IHRhaWwsZGlzdCxvdXRlcitzb2Z0KTt9Zm9yKGludCB5PTA7eTxoO3krKyl7UHVzaCh5Kncsc2VlbixxLHJlZiB0YWlsLGRpc3Qsb3V0ZXIrc29mdCk7UHVzaCh5Kncrdy0xLHNlZW4scSxyZWYgdGFpbCxkaXN0')
[void]$builder.Append('LG91dGVyK3NvZnQpO30KICAgd2hpbGUoaGVhZDx0YWlsKXtpbnQgcD1xW2hlYWQrK10seD1wJXcseT1wL3c7aWYoeD4wKVB1c2gocC0xLHNlZW4scSxyZWYgdGFpbCxkaXN0LG91dGVyK3NvZnQpO2lmKHg8dy0x')
[void]$builder.Append('KVB1c2gocCsxLHNlZW4scSxyZWYgdGFpbCxkaXN0LG91dGVyK3NvZnQpO2lmKHk+MClQdXNoKHAtdyxzZWVuLHEscmVmIHRhaWwsZGlzdCxvdXRlcitzb2Z0KTtpZih5PGgtMSlQdXNoKHArdyxzZWVuLHEscmVm')
[void]$builder.Append('IHRhaWwsZGlzdCxvdXRlcitzb2Z0KTt9CiAgIGRvdWJsZVtdIGFscGhhPW5ldyBkb3VibGVbbl07Zm9yKGludCBwPTA7cDxuO3ArKylhbHBoYVtwXT1zZWVuW3BdP0NsYW1wKChkaXN0W3BdLW91dGVyKS9zb2Z0')
[void]$builder.Append('LDAsMSk6MTsKICAgLy8gRW5jbG9zZWQgaG9sZXM6IHJlcXVpcmUgYSBjb25uZWN0ZWQgcGF0Y2ggb2YgbmVhci1iYWNrZ3JvdW5kIGNvbG9yLCBub3QgaXNvbGF0ZWQgcGluayBwaXhlbHMuCiAgIGlmKGhvbGU+')
[void]$builder.Append('MCl7Ym9vbFtdIHZpc2l0ZWQ9KGJvb2xbXSlzZWVuLkNsb25lKCk7Zm9yKGludCBwPTA7cDxuO3ArKyl7CiAgICBpZih2aXNpdGVkW3BdfHxkaXN0W3BdPmlubmVyKWNvbnRpbnVlO2hlYWQ9MDt0YWlsPTA7UHVz')
[void]$builder.Append('aChwLHZpc2l0ZWQscSxyZWYgdGFpbCxkaXN0LGlubmVyKTsKICAgIGludCBzdHJvbmc9MDt3aGlsZShoZWFkPHRhaWwpe2ludCB6PXFbaGVhZCsrXSx4PXoldyx5PXovdztpZihkaXN0W3pdPD1NYXRoLk1heCg4')
[void]$builder.Append('LGlubmVyKi42NSkpc3Ryb25nKys7aWYoeD4wKVB1c2goei0xLHZpc2l0ZWQscSxyZWYgdGFpbCxkaXN0LGlubmVyKTtpZih4PHctMSlQdXNoKHorMSx2aXNpdGVkLHEscmVmIHRhaWwsZGlzdCxpbm5lcik7aWYo')
[void]$builder.Append('eT4wKVB1c2goei13LHZpc2l0ZWQscSxyZWYgdGFpbCxkaXN0LGlubmVyKTtpZih5PGgtMSlQdXNoKHordyx2aXNpdGVkLHEscmVmIHRhaWwsZGlzdCxpbm5lcik7fQogICAgaWYodGFpbD49NCAmJiBzdHJvbmc+')
[void]$builder.Append('PU1hdGguTWF4KDIsdGFpbC80KSlmb3IoaW50IGs9MDtrPHRhaWw7aysrKWFscGhhW3Fba11dPTA7CiAgIH19CiAgIGZvcihpbnQgcD0wO3A8bjtwKyspaWYoYVtwKjQrM109PTApYWxwaGFbcF09MDsKICAgLy8g')
[void]$builder.Append('RWRnZS1vbmx5IGNvbG9yIGRlY29udGFtaW5hdGlvbi4gRml0IG9ic2VydmVkIFJHQiA9IGZvcmVncm91bmQqYWxwaGEgKyBiYWNrZ3JvdW5kKigxLWFscGhhKS4KICAgZG91YmxlW10gbWF0dGU9KGRvdWJsZVtd')
[void]$builder.Append('KWFscGhhLkNsb25lKCk7Ynl0ZVtdIHNyYz0oYnl0ZVtdKWEuQ2xvbmUoKTsKICAgZm9yKGludCB5PTA7eTxoO3krKylmb3IoaW50IHg9MDt4PHc7eCsrKXsKICAgIGludCBwPXkqdyt4LGk9cCo0O2lmKG1hdHRl')
[void]$builder.Append('W3BdPD0uMDI1KXtDbGVhcihhLHApO2NvbnRpbnVlO30KICAgIGJvb2wgYm9yZGVyPWZhbHNlO2ZvcihpbnQgZHk9LTE7ZHk8PTEmJiFib3JkZXI7ZHkrKylmb3IoaW50IGR4PS0xO2R4PD0xO2R4Kyspe2ludCB4')
[void]$builder.Append('eD14K2R4LHl5PXkrZHk7aWYoeHg+PTAmJnh4PHcmJnl5Pj0wJiZ5eTxoJiZtYXR0ZVt5eSp3K3h4XTwuMTIpe2JvcmRlcj10cnVlO2JyZWFrO319CiAgICBkb3VibGUgdj1tYXR0ZVtwXTtpbnQgYmVzdD0tMTtk')
[void]$builder.Append('b3VibGUgc2NvcmU9ZG91YmxlLk1heFZhbHVlLGZpdD0xOwogICAgaWYoYm9yZGVyfHx2PC45OSl7Zm9yKGludCBkeT0tZWRnZVJhZGl1cztkeTw9ZWRnZVJhZGl1cztkeSsrKWZvcihpbnQgZHg9LWVkZ2VSYWRp')
[void]$builder.Append('dXM7ZHg8PWVkZ2VSYWRpdXM7ZHgrKyl7CiAgICAgaW50IHh4PXgrZHgseXk9eStkeTtpZih4eDwwfHx4eD49d3x8eXk8MHx8eXk+PWh8fGR4KmR4K2R5KmR5PT0wKWNvbnRpbnVlO2ludCB6PXl5KncreHgsaj16')
[void]$builder.Append('KjQ7aWYobWF0dGVbel08Ljk5NXx8c3JjW2orM108MjIwfHxkaXN0W3pdPG91dGVyK3NvZnQrOCljb250aW51ZTsKICAgICBkb3VibGUgZG90PTAsbGVuPTA7Zm9yKGludCBjPTA7YzwzO2MrKyl7ZG91YmxlIGY9')
[void]$builder.Append('c3JjW2orY10tYmdbY107ZG90Kz0oc3JjW2krY10tYmdbY10pKmY7bGVuKz1mKmY7fWlmKGxlbjw5MDApY29udGludWU7ZG91YmxlIHQ9Q2xhbXAoZG90L2xlbiwwLDEpO2RvdWJsZSBlcnI9MDtmb3IoaW50IGM9')
[void]$builder.Append('MDtjPDM7YysrKXtkb3VibGUgZT1zcmNbaStjXS1iZ1tjXS10KihzcmNbaitjXS1iZ1tjXSk7ZXJyKz1lKmU7fWRvdWJsZSBzPWVycis1KihkeCpkeCtkeSpkeSk7aWYoczxzY29yZSl7c2NvcmU9cztmaXQ9dDti')
[void]$builder.Append('ZXN0PWo7fQogICAgfX0KICAgIGlmKGJlc3Q+PTAgJiYgc2NvcmU8NDUwICYmIGZpdDwuOTYgJiYgZml0Pi4wMiAmJiBkaXN0W3BdPG91dGVyK3NvZnQrMzUpe3Y9TWF0aC5NaW4odixmaXQpO2ZvcihpbnQgYz0w')
[void]$builder.Append('O2M8MztjKyspYVtpK2NdPUIoc3JjW2Jlc3QrY10pO30KICAgIGVsc2UgaWYodjwuOTkpe2ZvcihpbnQgYz0wO2M8MztjKyspYVtpK2NdPUIoKHNyY1tpK2NdLSgxLXYpKmJnW2NdKS9NYXRoLk1heCguMTIsdikp')
[void]$builder.Append('O30KICAgIGlmKHY8LjAzNSlDbGVhcihhLHApO2Vsc2UgYVtpKzNdPUIoc3JjW2krM10qdik7CiAgIH0KICB9CiAgaWYoIWtlZXBGcmFnbWVudHMpTWFpbkNvbXBvbmVudChhLHcsaCxtaW5BcmVhLG5lYXIpOwog')
[void]$builder.Append('IGlmKCFrZWVwU2hhZG93KVJlbW92ZVNoYWRvdyhhLHcsaCk7CiAgaWYodHJpbUJvdHRvbT4wKXtpbnQgYm90dG9tPS0xO2ZvcihpbnQgcD0wO3A8bjtwKyspaWYoYVtwKjQrM10+MTYpYm90dG9tPU1hdGguTWF4')
[void]$builder.Append('KGJvdHRvbSxwL3cpO2ZvcihpbnQgeT1NYXRoLk1heCgwLGJvdHRvbS10cmltQm90dG9tKzEpO3k8PWJvdHRvbTt5KyspZm9yKGludCB4PTA7eDx3O3grKylDbGVhcihhLHkqdyt4KTt9CiAgcmV0dXJuIFdyaXRl')
[void]$builder.Append('KGEsdyxoKTsKIH0KIHB1YmxpYyBzdGF0aWMgUmVjdGFuZ2xlIEJvdW5kcyhCaXRtYXAgYil7Ynl0ZVtdIGE9UmVhZChiKTtpbnQgbD1iLldpZHRoLHQ9Yi5IZWlnaHQscj0tMSxkPS0xO2ZvcihpbnQgeT0wO3k8')
[void]$builder.Append('Yi5IZWlnaHQ7eSsrKWZvcihpbnQgeD0wO3g8Yi5XaWR0aDt4KyspaWYoYVsoeSpiLldpZHRoK3gpKjQrM10+MTYpe2w9TWF0aC5NaW4obCx4KTtyPU1hdGguTWF4KHIseCk7dD1NYXRoLk1pbih0LHkpO2Q9TWF0')
[void]$builder.Append('aC5NYXgoZCx5KTt9cmV0dXJuIHI8MD9SZWN0YW5nbGUuRW1wdHk6UmVjdGFuZ2xlLkZyb21MVFJCKGwsdCxyKzEsZCsxKTt9CiBzdGF0aWMgZG91YmxlIFNpbmMoZG91YmxlIHgpe2lmKE1hdGguQWJzKHgpPDFl')
[void]$builder.Append('LTkpcmV0dXJuIDE7ZG91YmxlIHA9TWF0aC5QSSp4O3JldHVybiBNYXRoLlNpbihwKS9wO30KIHN0YXRpYyBkb3VibGUgTGFuY3pvcyhkb3VibGUgeCl7eD1NYXRoLkFicyh4KTtyZXR1cm4geD49Mz8wOlNpbmMo')
[void]$builder.Append('eCkqU2luYyh4LzMpO30KIHN0YXRpYyBieXRlW10gRGVub2lzZShieXRlW10gYSxpbnQgdyxpbnQgaCxpbnQgYW1vdW50KXtpZihhbW91bnQ9PTApcmV0dXJuIGE7Ynl0ZVtdIG89KGJ5dGVbXSlhLkNsb25lKCk7')
[void]$builder.Append('ZG91YmxlIHN0cmVuZ3RoPWFtb3VudC8xMDAuMDsKICBmb3IoaW50IHk9MTt5PGgtMTt5KyspZm9yKGludCB4PTE7eDx3LTE7eCsrKXtpbnQgaT0oeSp3K3gpKjQ7aWYoYVtpKzNdPDI0NSljb250aW51ZTtkb3Vi')
[void]$builder.Append('bGVbXSBzdW09bmV3IGRvdWJsZVszXTtkb3VibGUgd2VpZ2h0PTA7CiAgIGZvcihpbnQgZHk9LTE7ZHk8PTE7ZHkrKylmb3IoaW50IGR4PS0xO2R4PD0xO2R4Kyspe2ludCBqPWkrKGR5KncrZHgpKjQ7aWYoYVtq')
[void]$builder.Append('KzNdPDI0NSljb250aW51ZTtkb3VibGUgZD0wO2ZvcihpbnQgYz0wO2M8MztjKyspe2RvdWJsZSB2PWFbaStjXS1hW2orY107ZCs9dip2O31kb3VibGUgd3Q9TWF0aC5FeHAoLWQvNTAwLjApLygxK2R4KmR4K2R5')
[void]$builder.Append('KmR5KTt3ZWlnaHQrPXd0O2ZvcihpbnQgYz0wO2M8MztjKyspc3VtW2NdKz13dCphW2orY107fQogICBpZih3ZWlnaHQ+MClmb3IoaW50IGM9MDtjPDM7YysrKW9baStjXT1CKGFbaStjXStzdHJlbmd0aCooc3Vt')
[void]$builder.Append('W2NdL3dlaWdodC1hW2krY10pKTsKICB9cmV0dXJuIG87CiB9CiBwdWJsaWMgc3RhdGljIEJpdG1hcCBGaW5pc2goQml0bWFwIHNyYyxSZWN0YW5nbGUgY3JvcCxpbnQgc2NhbGUsaW50IHNoYXJwLGludCBkZW5v')
[void]$builder.Append('aXNlKXsKICBpbnQgc3c9Y3JvcC5XaWR0aCxzaD1jcm9wLkhlaWdodCx3PXN3KnNjYWxlLGg9c2gqc2NhbGU7Ynl0ZVtdIHNvdXJjZT1SZWFkKHNyYyksYT1uZXcgYnl0ZVtzdypzaCo0XTtmb3IoaW50IHk9MDt5')
[void]$builder.Append('PHNoO3krKylBcnJheS5Db3B5KHNvdXJjZSwoKGNyb3AuWSt5KSpzcmMuV2lkdGgrY3JvcC5YKSo0LGEseSpzdyo0LHN3KjQpOwogIGE9RGVub2lzZShhLHN3LHNoLGRlbm9pc2UpO2J5dGVbXSByZXN1bHQ7CiAg')
[void]$builder.Append('aWYoc2NhbGU9PTEpcmVzdWx0PWE7ZWxzZXsKICAgLy8gU2VwYXJhYmxlIExhbmN6b3MzIGluIHByZW11bHRpcGxpZWQgYWxwaGE7IGZ1bGx5IHRyYW5zcGFyZW50IFJHQiBuZXZlciBsZWFrcyBpbnRvIHRoZSBz')
[void]$builder.Append('cHJpdGUuCiAgIGZsb2F0W10gdG1wPW5ldyBmbG9hdFt3KnNoKjRdOwogICBpbnRbLF0gaWR4PW5ldyBpbnRbdyw2XTtkb3VibGVbLF0gd3Q9bmV3IGRvdWJsZVt3LDZdOwogICBmb3IoaW50IHg9MDt4PHc7eCsr')
[void]$builder.Append('KXtkb3VibGUgdT0oeCsuNSkvc2NhbGUtLjU7aW50IHM9KGludClNYXRoLkZsb29yKHUpLTI7ZG91YmxlIG5vcm09MDtmb3IoaW50IGs9MDtrPDY7aysrKXtpZHhbeCxrXT1zK2s7d3RbeCxrXT1MYW5jem9zKHUt')
[void]$builder.Append('cy1rKTtub3JtKz13dFt4LGtdO31mb3IoaW50IGs9MDtrPDY7aysrKXd0W3gsa10vPW5vcm07fQogICBmb3IoaW50IHk9MDt5PHNoO3krKylmb3IoaW50IHg9MDt4PHc7eCsrKXtpbnQgbz0oeSp3K3gpKjQ7Zm9y')
[void]$builder.Append('KGludCBrPTA7azw2O2srKyl7aW50IHh4PWlkeFt4LGtdO2lmKHh4PDB8fHh4Pj1zdyljb250aW51ZTtpbnQgaT0oeSpzdyt4eCkqNDtkb3VibGUgZj13dFt4LGtdLGFsPWFbaSszXS8yNTUuMDtmb3IoaW50IGM9')
[void]$builder.Append('MDtjPDM7YysrKXRtcFtvK2NdKz0oZmxvYXQpKGYqYWwqYVtpK2NdKTt0bXBbbyszXSs9KGZsb2F0KShmKmFbaSszXSk7fX0KICAgcmVzdWx0PW5ldyBieXRlW3cqaCo0XTtkb3VibGVbXSB3ZWlnaHRzPW5ldyBk')
[void]$builder.Append('b3VibGVbNl07ZG91YmxlW10gc3Vtcz1uZXcgZG91YmxlWzRdOwogICBmb3IoaW50IHk9MDt5PGg7eSsrKXtkb3VibGUgdT0oeSsuNSkvc2NhbGUtLjU7aW50IHM9KGludClNYXRoLkZsb29yKHUpLTI7ZG91Ymxl')
[void]$builder.Append('IG5vcm09MDtmb3IoaW50IGs9MDtrPDY7aysrKXt3ZWlnaHRzW2tdPUxhbmN6b3ModS1zLWspO25vcm0rPXdlaWdodHNba107fWZvcihpbnQgeD0wO3g8dzt4Kyspe0FycmF5LkNsZWFyKHN1bXMsMCw0KTtmb3Io')
[void]$builder.Append('aW50IGs9MDtrPDY7aysrKXtpbnQgeXk9cytrO2lmKHl5PDB8fHl5Pj1zaCljb250aW51ZTtpbnQgaT0oeXkqdyt4KSo0O2ZvcihpbnQgYz0wO2M8NDtjKyspc3Vtc1tjXSs9dG1wW2krY10qd2VpZ2h0c1trXS9u')
[void]$builder.Append('b3JtO31pbnQgbz0oeSp3K3gpKjQ7ZG91YmxlIGFsPUNsYW1wKHN1bXNbM10sMCwyNTUpO2lmKGFsPDUpY29udGludWU7cmVzdWx0W28rM109QihhbCk7Zm9yKGludCBjPTA7YzwzO2MrKylyZXN1bHRbbytjXT1C')
[void]$builder.Append('KENsYW1wKHN1bXNbY10sMCxhbCkqMjU1L2FsKTt9fQogIH0KICBpZihzaGFycD09MClyZXR1cm4gV3JpdGUocmVzdWx0LHcsaCk7Ynl0ZVtdIG91dHB1dD0oYnl0ZVtdKXJlc3VsdC5DbG9uZSgpOwogIC8vIEx1')
[void]$builder.Append('bWluYW5jZS1vbmx5LCBhbHBoYS1hd2FyZSBzaGFycGVuaW5nOyBwcmVzZXJ2ZSBodWUgYW5kIGxpbWl0IGhhbG9zLgogIGZvcihpbnQgeT0xO3k8aC0xO3krKylmb3IoaW50IHg9MTt4PHctMTt4Kyspe2ludCBp')
[void]$builder.Append('PSh5KncreCkqNDtpZihyZXN1bHRbaSszXTwyMjUpY29udGludWU7ZG91YmxlIGNlbnRlcj0uMTE0KnJlc3VsdFtpXSsuNTg3KnJlc3VsdFtpKzFdKy4yOTkqcmVzdWx0W2krMl0sc3VtPTAsd2VpZ2h0PTAsbG89')
[void]$builder.Append('Y2VudGVyLGhpPWNlbnRlcjsKICAgZm9yKGludCBkeT0tMTtkeTw9MTtkeSsrKWZvcihpbnQgZHg9LTE7ZHg8PTE7ZHgrKyl7aW50IGo9aSsoZHkqdytkeCkqNDtkb3VibGUgYWw9cmVzdWx0W2orM10vMjU1LjA7')
[void]$builder.Append('aWYoYWw8Ljc1KWNvbnRpbnVlO2RvdWJsZSB2PS4xMTQqcmVzdWx0W2pdKy41ODcqcmVzdWx0W2orMV0rLjI5OSpyZXN1bHRbaisyXTtkb3VibGUgd3Q9YWwqKGR4PT0wPzI6MSkqKGR5PT0wPzI6MSk7c3VtKz12')
[void]$builder.Append('Knd0O3dlaWdodCs9d3Q7bG89TWF0aC5NaW4obG8sdik7aGk9TWF0aC5NYXgoaGksdik7fQogICBpZih3ZWlnaHQ8PTApY29udGludWU7ZG91YmxlIGRldGFpbD1jZW50ZXItc3VtL3dlaWdodDtpZihNYXRoLkFi')
[void]$builder.Append('cyhkZXRhaWwpPDIpY29udGludWU7ZG91YmxlIHRhcmdldD1DbGFtcChjZW50ZXIrZGV0YWlsKnNoYXJwLzEwMC4wLGxvLTUsaGkrNSk7ZG91YmxlIGRlbHRhPUNsYW1wKHRhcmdldC1jZW50ZXIsLTIyLDIyKTtm')
[void]$builder.Append('b3IoaW50IGM9MDtjPDM7YysrKW91dHB1dFtpK2NdPUIocmVzdWx0W2krY10rZGVsdGEpOwogIH1yZXR1cm4gV3JpdGUob3V0cHV0LHcsaCk7CiB9Cn0K')
$csharp = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($builder.ToString()))
$sha = [Security.Cryptography.SHA256]::Create()
try { $actual = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($csharp))).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose() }
if ($actual -ne '0e05e11ac8ee95ed28920e4851cab207596f7bdca70f135e85b51ad4ed72ba2c') { throw 'Embedded source integrity check failed. Re-extract the ZIP.' }
if (-not ('SpriteCPU_V3' -as [type])) { Add-Type -ReferencedAssemblies 'System.Drawing.dll' -TypeDefinition $csharp }
if ($CheckOnly) { Write-Host 'OK: PowerShell parsed and C# compiled successfully.' -ForegroundColor Green; return }
if ($InputFolder) {
    if ($InputFile) { throw 'Use InputFile or InputFolder, not both.' }
    $files = @(Get-ChildItem -LiteralPath $InputFolder -File | Where-Object { $_.Extension -in '.gif','.png','.jpg','.jpeg','.bmp' })
    if (!$files.Count) { throw 'No supported image files found.' }
    $pass = @{Tolerance=$Tolerance;Softness=$Softness;Scale=$Scale;Sharpen=$Sharpen;Denoise=$Denoise;HoleTolerance=$HoleTolerance;MinFragmentArea=$MinFragmentArea;NearFragment=$NearFragment;EdgeRadius=$EdgeRadius;Padding=$Padding;AutoColor=[bool]$AutoColor;KeepFragments=[bool]$KeepFragments;KeepShadow=[bool]$KeepShadow;TrimBottom=$TrimBottom;NoOpen=$true}
    $failed=0
    foreach ($item in $files) {
        $child = $pass.Clone(); $child.InputFile = $item.FullName
        if ($OutputDir) { $child.OutputDir = Join-Path $OutputDir ($item.Name+'_sprites_v3_'+[Guid]::NewGuid().ToString('N').Substring(0,8)) }
        try { & $PSCommandPath @child } catch { $failed++; Write-Warning ($item.Name+': '+$_.Exception.Message) }
    }
    Write-Host "Batch finished: $($files.Count-$failed) succeeded, $failed failed."
    return
}
Add-Type -AssemblyName System.Windows.Forms
if (!$InputFile) {
 $dialog=New-Object System.Windows.Forms.OpenFileDialog
 $dialog.Filter='GIF files (*.gif)|*.gif|Images (*.png;*.jpg)|*.png;*.jpg|All files (*.*)|*.*'
 if ($dialog.ShowDialog() -ne 'OK') { return }; $InputFile=$dialog.FileName
}
$InputFile=(Resolve-Path -LiteralPath $InputFile).Path
if (!$OutputDir) { $OutputDir=Join-Path ([IO.Path]::GetDirectoryName($InputFile)) (([IO.Path]::GetFileNameWithoutExtension($InputFile))+'_sprites_v3_'+(Get-Date -Format 'yyyyMMdd_HHmmss')) }
$OutputDir = [IO.Path]::GetFullPath($OutputDir)
if (Test-Path -LiteralPath (Join-Path $OutputDir 'frames')) {
    throw 'Output frames directory already exists. Choose a new OutputDir to avoid stale frames.'
}
$img=[System.Drawing.Image]::FromFile($InputFile)
$frames=New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$meta=@(); $crop=[System.Drawing.Rectangle]::Empty
try {
 $dim=[System.Drawing.Imaging.FrameDimension]::new($img.FrameDimensionsList[0]); $count=$img.GetFrameCount($dim)
 $delays=$null; try { $delays=$img.GetPropertyItem(0x5100).Value } catch {}
 for($i=0;$i -lt $count;$i++){
  [void]$img.SelectActiveFrame($dim,$i)
  $b=[System.Drawing.Bitmap]::new($img.Width,$img.Height,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g=[System.Drawing.Graphics]::FromImage($b); try {$g.DrawImage($img,0,0,$img.Width,$img.Height)} finally {$g.Dispose()}
  try {$f=[SpriteCPU_V3]::Key($b,$Tolerance,$Softness,$HoleTolerance,[bool]$KeepFragments,[bool]$KeepShadow,$TrimBottom,$MinFragmentArea,$NearFragment,$EdgeRadius,(-not $AutoColor))} finally {$b.Dispose()}; $frames.Add($f)
  $r=[SpriteCPU_V3]::Bounds($f); if(!$r.IsEmpty){if($crop.IsEmpty){$crop=$r}else{$crop=[System.Drawing.Rectangle]::Union($crop,$r)}}
  $ms=100; if($delays -and $delays.Length -ge 4*($i+1)){$ms=[Math]::Max(10,10*[BitConverter]::ToInt32($delays,4*$i))}
  $meta+=@{file=('frames/frame_{0:D4}.png' -f ($i+1));durationMs=$ms}
  Write-Progress -Activity 'Extract and remove background' -PercentComplete (100*($i+1)/$count)
 }
 if($crop.IsEmpty){throw 'All frames are empty. Reduce Tolerance.'}; $pivotX=($crop.Left+$crop.Right)/2.0; $pivotY=$crop.Bottom; $crop.Inflate($Padding,$Padding);$crop=[System.Drawing.Rectangle]::Intersect($crop,[System.Drawing.Rectangle]::new(0,0,$img.Width,$img.Height))
 [void](New-Item -ItemType Directory -Force -Path (Join-Path $OutputDir 'frames'))
 for($i=0;$i -lt $count;$i++){ $out=[SpriteCPU_V3]::Finish($frames[$i],$crop,$Scale,$Sharpen,$Denoise);try{$out.Save((Join-Path $OutputDir $meta[$i].file),[System.Drawing.Imaging.ImageFormat]::Png)}finally{$out.Dispose()};Write-Progress -Activity 'Sharpen and export' -PercentComplete (100*($i+1)/$count) }
 @{frameCount=$count;width=($crop.Width*$Scale);height=($crop.Height*$Scale);sourceCrop=@{x=$crop.X;y=$crop.Y;width=$crop.Width;height=$crop.Height};pivot=@{x=($pivotX-$crop.X)*$Scale;y=($pivotY-$crop.Y)*$Scale};sourceSize=@{width=$img.Width;height=$img.Height};frames=@($meta)}|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 (Join-Path $OutputDir 'animation.json')
 $json=ConvertTo-Json -InputObject ([object[]]$meta) -Depth 4 -Compress
 $html = '<!doctype html><meta charset="utf-8"><title>Sprite preview</title><style>body{background:#17181c;color:#eee;font:16px system-ui;text-align:center}button,select,input{margin:6px;padding:7px}#stage{margin:12px auto;max-width:90vw;width:max-content;background:repeating-conic-gradient(#777 0% 25%,#aaa 0% 50%) 0/24px 24px}img{display:block;max-width:90vw;max-height:65vh;object-fit:contain}</style><h2>Sprite QA — __COUNT__ frames</h2><button id="play">Pause</button><select id="bg"><option value="">Checkerboard</option><option value="#fff">White</option><option value="#111">Black</option><option value="#00b34e">Green</option></select><select id="speed"><option value="1">1x</option><option value="0.5">0.5x</option><option value="2">2x</option></select><div id="stage"><img id="sprite"></div><input id="seek" type="range" min="0" value="0"><span id="label"></span><script>const frames=__FRAMES__;let i=0,run=true,timer;const el=document.getElementById("sprite"),seek=document.getElementById("seek"),label=document.getElementById("label"),play=document.getElementById("play"),speed=document.getElementById("speed");seek.max=frames.length-1;const images=frames.map(f=>{const im=new Image();im.src=f.file;return im});function show(){el.src=frames[i].file;seek.value=i;label.textContent=(i+1)+" / "+frames.length+" — "+frames[i].durationMs+" ms"}function tick(){clearTimeout(timer);show();if(run)timer=setTimeout(()=>{i=(i+1)%frames.length;tick()},frames[i].durationMs/Number(speed.value))}play.onclick=()=>{run=!run;play.textContent=run?"Pause":"Play";tick()};seek.oninput=()=>{run=false;play.textContent="Play";i=Number(seek.value);tick()};speed.onchange=tick;document.getElementById("bg").onchange=e=>document.getElementById("stage").style.background=e.target.value;tick();</script>'
 $html = $html.Replace('__COUNT__', [string]$count).Replace('__FRAMES__', $json)
 $html |Set-Content -Encoding UTF8 (Join-Path $OutputDir 'preview.html')
 Write-Host "DONE: $count frames -> $OutputDir" -ForegroundColor Green
 if($count -eq 1){Write-Warning 'Source contains only one frame. No animated sequence can be extracted.'}
 if (!$NoOpen) { Invoke-Item $OutputDir }
} finally {foreach($f in $frames){$f.Dispose()};$img.Dispose()}
# END GIF_SPRITE_CPU_V3
