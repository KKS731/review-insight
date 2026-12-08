# 覆盖 PyInstaller 自带的 nltk 钩子：它会把本机全部 NLTK 语料（约 300MB）打进去。
# 便携版只需要 stopwords / wordnet，由 scripts/package.py 单独复制到 exe 旁的 nltk_data。
from PyInstaller.utils.hooks import collect_data_files

datas = collect_data_files("nltk")
